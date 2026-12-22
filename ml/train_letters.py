"""Train and evaluate the static ISL fingerspelling classifier."""
import argparse
from pathlib import Path, PurePosixPath
import zipfile

import cv2
import joblib
import mediapipe as mp
import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score

from features import FRAME_DIM, frame_vec

ROOT = Path(__file__).resolve().parent.parent
SPLITS = {"training": "train", "validation": "validation", "testing": "test"}
LETTERS = set("ABCDEFGHIJKLMNOPQRSTUVWXYZ")


def choose_confidence_threshold(labels, probabilities, classes, minimum_precision=0.95):
    confidence = probabilities.max(axis=1)
    predicted = classes[probabilities.argmax(axis=1)]
    correct = predicted == labels
    thresholds = np.unique(confidence)
    eligible = []
    for threshold in thresholds:
        accepted = confidence >= threshold
        precision = correct[accepted].mean()
        if precision >= minimum_precision:
            eligible.append((accepted.mean(), threshold))
    return max(eligible)[1] if eligible else 1.01


def collect_features(archive_path, cache_path):
    if cache_path.is_file():
        with np.load(cache_path) as cache:
            features = {
                split: cache[f"X_{split}"].astype(np.float32)
                for split in SPLITS.values()
            }
            labels = {
                split: cache[f"y_{split}"].astype(str)
                for split in SPLITS.values()
            }
        return features, labels

    features = {split: [] for split in SPLITS.values()}
    labels = {split: [] for split in SPLITS.values()}
    counts = {split: 0 for split in SPLITS.values()}
    detector = mp.solutions.hands.Hands(
        static_image_mode=True,
        max_num_hands=2,
        min_detection_confidence=0.4,
        model_complexity=1,
    )
    try:
        with zipfile.ZipFile(archive_path) as archive:
            images = []
            for entry in archive.infolist():
                if Path(entry.filename).suffix.lower() not in {".jpg", ".jpeg", ".png"}:
                    continue
                parts = PurePosixPath(entry.filename.replace("\\", "/")).parts
                split = next(
                    (
                        split_name
                        for piece in parts
                        for prefix, split_name in SPLITS.items()
                        if piece.casefold().startswith(prefix)
                    ),
                    None,
                )
                if split is None:
                    continue
                letter = next((piece.upper() for piece in parts if piece.upper() in LETTERS), None)
                if letter:
                    images.append((entry, split, letter))

            if not images:
                raise ValueError("No labeled A-Z images found in the dataset archive.")

            for index, (entry, split, letter) in enumerate(images, start=1):
                image_bytes = np.frombuffer(archive.read(entry), dtype=np.uint8)
                image = cv2.imdecode(image_bytes, cv2.IMREAD_COLOR)
                if image is None:
                    continue
                result = detector.process(cv2.cvtColor(image, cv2.COLOR_BGR2RGB))
                found = result.multi_hand_landmarks or []
                if not found:
                    continue
                hands = [
                    [[point.x, point.y] for point in hand.landmark]
                    for hand in found
                ]
                features[split].append(frame_vec(hands))
                labels[split].append(letter)
                counts[split] += 1
                if index % 500 == 0:
                    print(f"Processed {index}/{len(images)} images; detected hands in {counts[split]} {split} images.")
    finally:
        detector.close()

    for split in SPLITS.values():
        if not features[split]:
            raise ValueError(f"No usable hand landmarks found in the {split} split.")
        features[split] = np.asarray(features[split], dtype=np.float32)
        labels[split] = np.asarray(labels[split])
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(
        cache_path,
        **{
            key: value
            for split in SPLITS.values()
            for key, value in ((f"X_{split}", features[split]), (f"y_{split}", labels[split]))
        },
    )
    return features, labels


def evaluate(model, features, labels, threshold):
    probabilities = model.predict_proba(features)
    predicted = model.classes_[probabilities.argmax(axis=1)]
    confidence = probabilities.max(axis=1)
    accepted = confidence >= threshold
    accuracy = accuracy_score(labels, predicted)
    coverage = float(accepted.mean())
    precision = float((predicted[accepted] == labels[accepted]).mean()) if accepted.any() else 0.0
    return accuracy, coverage, precision


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dataset", type=Path, default=ROOT / "data" / "realsign-dataset.zip")
    parser.add_argument("--cache", type=Path, default=ROOT / "data" / "letter-keypoints.npz")
    parser.add_argument("--out", type=Path, default=ROOT / "ml" / "letter_model.joblib")
    args = parser.parse_args()

    features, labels = collect_features(args.dataset, args.cache)
    train_X, train_y = features["train"], labels["train"]
    validation_X, validation_y = features["validation"], labels["validation"]
    test_X, test_y = features["test"], labels["test"]

    if set(train_y) != LETTERS or set(validation_y) != LETTERS or set(test_y) != LETTERS:
        raise ValueError("Training, validation, and testing splits must each contain all 26 letters.")

    model = RandomForestClassifier(
        n_estimators=400,
        class_weight="balanced_subsample",
        max_features="sqrt",
        n_jobs=-1,
        random_state=42,
    )
    model.fit(train_X, train_y)
    validation_probabilities = model.predict_proba(validation_X)
    threshold = choose_confidence_threshold(
        validation_y,
        validation_probabilities,
        model.classes_,
    )

    validation_metrics = evaluate(model, validation_X, validation_y, threshold)
    test_metrics = evaluate(model, test_X, test_y, threshold)
    print(f"Features: {FRAME_DIM}; samples: train={len(train_y)}, validation={len(validation_y)}, test={len(test_y)}")
    print(f"Confidence threshold (selected on validation): {threshold:.3f}")
    print(f"Validation accuracy/coverage/accepted precision: {validation_metrics[0]:.1%}/{validation_metrics[1]:.1%}/{validation_metrics[2]:.1%}")
    print(f"Test accuracy/coverage/accepted precision: {test_metrics[0]:.1%}/{test_metrics[1]:.1%}/{test_metrics[2]:.1%}")

    if test_metrics[2] < 0.95 or test_metrics[1] < 0.10:
        raise SystemExit("Held-out results are not reliable enough to install this model.")

    args.out.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(
        {
            "model": model,
            "classes": [str(label) for label in model.classes_],
            "confidence_threshold": float(threshold),
            "feature_dim": FRAME_DIM,
            "test_accuracy": float(test_metrics[0]),
            "test_coverage": float(test_metrics[1]),
            "test_accepted_precision": float(test_metrics[2]),
            "dataset": "RealSign ISL Fingerspelling Dataset (CC0 1.0)",
        },
        args.out,
        compress=3,
    )
    print(f"Saved validated letter model to {args.out}")


if __name__ == "__main__":
    main()
