"""Straighten a page whose text lines run slightly uphill or downhill (a scan fed in at a slant, a photo whose
edges are straighter than its text). Tilted lines make every OCR box taller than the text and overlap their
neighbours, which breaks paragraph grouping and leaves slivers of the old text when it is erased."""
import cv2
import numpy as np

MAX_ANGLE = 5.0  # degrees searched either way
MIN_ANGLE = 0.3  # a smaller tilt is left alone
WORK_EDGE = 900  # long edge of the image used to measure the tilt


def _sharpness(ink: np.ndarray, angle: float) -> float:
    """How sharply the rows separate into text lines and gaps when the page is turned by `angle` degrees."""
    h, w = ink.shape
    m = cv2.getRotationMatrix2D((w / 2, h / 2), angle, 1.0)
    rows = cv2.warpAffine(ink, m, (w, h), flags=cv2.INTER_LINEAR).sum(axis=1)
    return float(np.sum(np.diff(rows) ** 2))


def skew_angle(img: np.ndarray) -> float:
    """The angle in degrees to rotate the page by (counter-clockwise positive, as OpenCV) to level its text."""
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY) if img.ndim == 3 else img
    scale = WORK_EDGE / max(gray.shape)
    small = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) if scale < 1 else gray
    ink = cv2.adaptiveThreshold(small, 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY_INV, 25, 15)
    ink = cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8)).astype(np.float32) / 255.0
    if ink.mean() < 0.01:  # a nearly blank page has no lines to follow
        return 0.0
    best = max(np.arange(-MAX_ANGLE, MAX_ANGLE + 1e-6, 0.5), key=lambda a: _sharpness(ink, a))
    best = max(np.arange(best - 0.5, best + 0.5 + 1e-6, 0.1), key=lambda a: _sharpness(ink, a))
    return float(best)


def deskew(img: np.ndarray) -> np.ndarray:
    angle = skew_angle(img)
    if abs(angle) < MIN_ANGLE or abs(angle) >= MAX_ANGLE - 0.05:  # at the search limit it is probably not a skew
        return img
    h, w = img.shape[:2]
    m = cv2.getRotationMatrix2D((w / 2, h / 2), angle, 1.0)
    return cv2.warpAffine(img, m, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
