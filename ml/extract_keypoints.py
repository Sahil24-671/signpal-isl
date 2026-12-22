"""Turn INCLUDE videos into hand-keypoint sequences.

Examples (run from the project root):
  python ml/extract_keypoints.py --videos D:/INCLUDE --max-classes 20
  python ml/extract_keypoints.py --videos D:/INCLUDE --words "Yellow,White,quiet,long"
"""
import argparse
import collections
import re
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np

from features import frame_vec, resample, trim

ROOT = Path(__file__).resolve().parent.parent
EXTS = {".mov", ".mp4", ".avi", ".mkv"}


def clean(name):
    """'50. Yellow' -> 'Yellow'"""
    return re.sub(r"^\d+\.\s*", "", name).strip()


def video_frames(path, hands, step):
    cap = cv2.VideoCapture(str(path))
    out, i = [], 0
    while True:
        ok, img = cap.read()
        if not ok:
            break
        if i % step == 0:
            h, w = img.shape[:2]
            if w > 640:
                img = cv2.resize(img, (640, int(h * 640 / w)))
            res = hands.process(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
            found = res.multi_hand_landmarks or []
            out.append([[[p.x, p.y] for p in hand.landmark] for hand in found])
        i += 1
    cap.release()
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--videos", required=True, help="folder with the INCLUDE videos")
    ap.add_argument("--max-classes", type=int, default=20)
    ap.add_argument("--words", default="", help="comma-separated words to use instead")
    ap.add_argument("--step", type=int, default=2, help="use every Nth frame")
    ap.add_argument("--out", default=str(ROOT / "data" / "keypoints.npz"))
    args = ap.parse_args()

    by_label = collections.defaultdict(list)
    for p in Path(args.videos).rglob("*"):
        if p.suffix.lower() in EXTS:
            by_label[clean(p.parent.name)].append(p)

    if args.words:
        wanted = {w.strip().lower() for w in args.words.split(",") if w.strip()}
        labels = [l for l in by_label if l.lower() in wanted]
    else:
        ranked = sorted(by_label.items(), key=lambda kv: -len(kv[1]))
        labels = [l for l, _ in ranked[:args.max_classes]]
    if not labels:
        raise SystemExit("No matching videos found. Check the --videos folder.")

    X, y = [], []
    for label in labels:
        for p in by_label[label]:
            with mp.solutions.hands.Hands(max_num_hands=2,
                                          min_detection_confidence=0.5,
                                          min_tracking_confidence=0.5) as hands:
                frames = video_frames(p, hands, args.step)
            seq = resample(trim([frame_vec(f) for f in frames]))
            if seq.any():
                X.append(seq)
                y.append(label)
        print(f"{label}: {sum(1 for v in y if v == label)} videos")

    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(args.out, X=np.array(X), y=np.array(y))
    print(f"Saved {len(X)} samples, {len(set(y))} signs -> {args.out}")


if __name__ == "__main__":
    main()
