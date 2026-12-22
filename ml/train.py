"""Train the sign recogniser. Run from the project root: python ml/train.py"""
import argparse
import collections
from pathlib import Path

import joblib
import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score
from sklearn.model_selection import train_test_split

ROOT = Path(__file__).resolve().parent.parent


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=str(ROOT / "data" / "keypoints.npz"))
    ap.add_argument("--out", default=str(ROOT / "ml" / "model.joblib"))
    args = ap.parse_args()

    d = np.load(args.data)
    X = d["X"].reshape(len(d["X"]), -1)
    y = d["y"]
    counts = collections.Counter(y)
    keep = np.array([counts[l] >= 3 for l in y])  # drop signs with too few videos
    X, y = X[keep], y[keep]

    Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=0.2, stratify=y, random_state=42)
    clf = RandomForestClassifier(n_estimators=400, n_jobs=-1, random_state=42).fit(Xtr, ytr)
    acc = accuracy_score(yte, clf.predict(Xte))
    print(f"Test accuracy: {acc:.0%} across {len(set(y))} signs")

    clf.fit(X, y)  # final model learns from everything
    joblib.dump(clf, args.out)
    print(f"Saved model -> {args.out}")


if __name__ == "__main__":
    main()
