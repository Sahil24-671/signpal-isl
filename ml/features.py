"""Shared by training and the web server so both see exactly the same numbers."""
import numpy as np

T = 20           # every sign is stretched/squeezed to this many frames
FRAME_DIM = 88   # 2 hands x (21 points x 2 coords + wrist x,y)


def frame_vec(hands):
    """hands: list of hands, each hand = 21 [x, y] points (image coords 0-1)."""
    out = np.zeros(FRAME_DIM, dtype=np.float32)
    hands = sorted(hands, key=lambda h: h[0][0])[:2]  # left-most hand first
    for i, hand in enumerate(hands):
        pts = np.asarray(hand, dtype=np.float32)[:, :2]
        wrist = pts[0]
        size = np.linalg.norm(pts[9] - wrist) + 1e-6          # hand size
        out[i * 44:i * 44 + 42] = ((pts - wrist) / size).ravel()  # finger shape
        out[i * 44 + 42:i * 44 + 44] = wrist                      # hand position
    return out


def trim(seq):
    """Cut empty frames (no hands) from the start and end."""
    keep = [i for i, v in enumerate(seq) if v.any()]
    return seq[keep[0]:keep[-1] + 1] if keep else []


def resample(seq, t=T):
    seq = np.asarray(seq, dtype=np.float32)
    if len(seq) == 0:
        return np.zeros((t, FRAME_DIM), dtype=np.float32)
    idx = np.linspace(0, len(seq) - 1, t)
    lo = np.floor(idx).astype(int)
    hi = np.minimum(lo + 1, len(seq) - 1)
    w = (idx - lo)[:, None]
    return seq[lo] * (1 - w) + seq[hi] * w


def sequence_features(frames):
    """frames: list of per-frame hand lists -> one flat feature vector."""
    seq = [frame_vec(f) for f in frames]
    return resample(trim(seq)).ravel()
