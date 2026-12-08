"""Make Ollama stable on this PC (Ryzen 9800X3D, Windows hides AVX-512 from programs). Run it again after every Ollama update,
which puts the original files back:

    uv run python scripts/fix_ollama.py            # check only: what is fixed and what is not
    uv run python scripts/fix_ollama.py --apply    # fix it (stop Ollama first: Settings > Services, or run.bat -Stop)
    uv run python scripts/fix_ollama.py --undo     # put the originals back

Two things die with "illegal instruction" (exit 0xc000001d) because the code picks AVX-512 paths from CPUID:
1. Ollama's AVX-512 CPU backends (ggml-cpu-*.dll for skylakex, icelake, ...). They are renamed to .bak, so Ollama falls back to
   the plain AVX2 one (haswell).
2. cuBLAS inside Ollama's CUDA runtime, which embedding models use (chat models do not). The cuBLAS 12.6.4.1 pair from the Paddle
   venv (paddle_ocr/, the one version known to work here) replaces the one in lib/ollama/cuda_v12 (originals kept as .orig), and
   `[services.ollama.env] OLLAMA_LLM_LIBRARY = "cuda_v12"` in config.toml makes Ollama use that runtime.
"""
import argparse
import os
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIB = Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Ollama" / "lib" / "ollama"
CUDA12 = LIB / "cuda_v12"
PADDLE_CUBLAS = ROOT / "paddle_ocr" / ".venv" / "Lib" / "site-packages" / "nvidia" / "cublas" / "bin"
CUBLAS = ("cublas64_12.dll", "cublasLt64_12.dll")
# CPU backends that need more than AVX2 (the AVX-512 ones, and alderlake which also reports AVX-VNNI here).
RISKY = ("alderlake", "cannonlake", "cascadelake", "cooperlake", "icelake", "sapphirerapids", "skylakex", "zen4")


def cpu_dlls() -> list[Path]:
    return [LIB / f"ggml-cpu-{name}.dll" for name in RISKY if (LIB / f"ggml-cpu-{name}.dll").exists()]


def cublas_swapped() -> bool:
    ours = [PADDLE_CUBLAS / n for n in CUBLAS]
    return all(p.exists() and (CUDA12 / n).exists() and (CUDA12 / n).stat().st_size == p.stat().st_size
               for n, p in zip(CUBLAS, ours))


def report() -> bool:
    if not LIB.is_dir():
        print(f"Ollama is not installed here: {LIB}")
        return False
    todo = cpu_dlls()
    print(f"CPU backends still active that can crash: {[p.name for p in todo] or 'none'}")
    print(f"cuBLAS 12.6.4.1 in cuda_v12: {'yes' if cublas_swapped() else 'NO'}")
    ok = not todo and cublas_swapped()
    print("Ollama is fixed." if ok else "Not fixed: run with --apply (with Ollama stopped).")
    return ok


def apply() -> None:
    for p in cpu_dlls():
        p.rename(p.with_name(p.name + ".bak"))
        print(f"renamed {p.name} -> {p.name}.bak")
    if not all((PADDLE_CUBLAS / n).exists() for n in CUBLAS):
        sys.exit(f"cuBLAS 12.6.4.1 not found in {PADDLE_CUBLAS} (run: cd paddle_ocr; uv sync)")
    for n in CUBLAS:
        target, backup = CUDA12 / n, CUDA12 / (n + ".orig")
        if not backup.exists():
            shutil.copy2(target, backup)
        shutil.copy2(PADDLE_CUBLAS / n, target)
        print(f"copied {n} (original kept as {backup.name})")


def undo() -> None:
    for p in LIB.glob("ggml-cpu-*.dll.bak"):
        p.rename(p.with_suffix(""))
        print(f"restored {p.with_suffix('').name}")
    for n in CUBLAS:
        backup = CUDA12 / (n + ".orig")
        if backup.exists():
            shutil.copy2(backup, CUDA12 / n)
            print(f"restored {n}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    group = ap.add_mutually_exclusive_group()
    group.add_argument("--apply", action="store_true", help="rename the CPU backends and swap cuBLAS")
    group.add_argument("--undo", action="store_true", help="put the original files back")
    args = ap.parse_args()
    try:
        if args.apply:
            apply()
        elif args.undo:
            undo()
    except PermissionError as e:
        sys.exit(f"{e}\nOllama is probably running: stop it first (Settings > Services).")
    sys.exit(0 if report() else 1)
