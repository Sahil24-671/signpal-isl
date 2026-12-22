import unittest
from unittest.mock import patch

import numpy as np

from backend import app as signpal


def sample_hands():
    hand = [[0.4 + index * 0.001, 0.5 + index * 0.001] for index in range(21)]
    return [hand]


class StubLetterModel:
    classes_ = np.array(["A", "B"])

    def __init__(self, probabilities):
        self.probabilities = probabilities
        self.features = None

    def predict_proba(self, features):
        self.features = features
        return np.array([self.probabilities])


class LetterRecognitionTests(unittest.TestCase):
    def setUp(self):
        self.client = signpal.app.test_client()

    def test_letter_model_status_reports_missing_model(self):
        with patch.object(signpal, "letter_model", None):
            response = self.client.get("/api/letter-model-status")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json(), {"available": False})

    def test_prediction_returns_accepted_letter_and_landmark_features(self):
        model = StubLetterModel([0.95, 0.05])
        artifact = {
            "model": model,
            "classes": ["A", "B"],
            "confidence_threshold": 0.8,
        }
        with patch.object(signpal, "letter_model", artifact):
            response = self.client.post(
                "/api/predict-letter",
                json={"hands": sample_hands()},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["letter"], "A")
        self.assertTrue(response.get_json()["accepted"])
        self.assertEqual(model.features.shape, (1, signpal.FRAME_DIM))

    def test_prediction_does_not_accept_a_low_confidence_letter(self):
        artifact = {
            "model": StubLetterModel([0.55, 0.45]),
            "confidence_threshold": 0.8,
        }
        with patch.object(signpal, "letter_model", artifact):
            response = self.client.post(
                "/api/predict-letter",
                json={"hands": sample_hands()},
            )

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.get_json()["accepted"])

    def test_prediction_rejects_malformed_hand_landmarks(self):
        artifact = {
            "model": StubLetterModel([0.95, 0.05]),
            "confidence_threshold": 0.8,
        }
        with patch.object(signpal, "letter_model", artifact):
            response = self.client.post(
                "/api/predict-letter",
                json={"hands": [[[0.5, 0.5]]]},
            )

        self.assertEqual(response.status_code, 400)
        self.assertIn("21 landmarks", response.get_json()["error"])


if __name__ == "__main__":
    unittest.main()
