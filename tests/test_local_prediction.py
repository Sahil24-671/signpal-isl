import unittest
from unittest.mock import patch

import numpy as np

from backend import app as signpal


def sample_frames():
    hand = [[0.4 + index * 0.001, 0.5 + index * 0.001] for index in range(21)]
    return [[hand] for _ in range(5)]


class StubModel:
    classes_ = np.array(["hello", "help"])

    def __init__(self):
        self.features = None

    def predict_proba(self, features):
        self.features = features
        return np.array([[0.8, 0.2]])


class LocalPredictionTests(unittest.TestCase):
    def test_model_status_reports_when_no_local_model_is_installed(self):
        with patch.object(signpal, "sign_model", None):
            response = signpal.app.test_client().get("/api/model-status")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json(), {"available": False})

    def test_model_status_reports_an_installed_local_model(self):
        with patch.object(signpal, "sign_model", StubModel()):
            response = signpal.app.test_client().get("/api/model-status")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json(), {"available": True})

    def test_predict_uses_hand_landmarks_and_local_model(self):
        model = StubModel()
        with patch.object(signpal, "sign_model", model):
            response = signpal.app.test_client().post(
                "/api/predict",
                json={"frames": sample_frames()},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["top"][0]["label"], "hello")
        self.assertEqual(model.features.shape, (1, 20 * 88))

    def test_predict_reports_model_not_trained_without_calling_an_external_provider(self):
        with patch.object(signpal, "sign_model", None):
            response = signpal.app.test_client().post(
                "/api/predict",
                json={"frames": sample_frames()},
            )

        self.assertEqual(response.status_code, 503)
        self.assertIn("No local sign model is trained", response.get_json()["error"])

    def test_predict_rejects_invalid_hand_landmarks(self):
        with patch.object(signpal, "sign_model", StubModel()):
            response = signpal.app.test_client().post(
                "/api/predict",
                json={"frames": [[[0.5, 0.5]] for _ in range(5)]},
            )

        self.assertEqual(response.status_code, 400)
        self.assertIn("21 landmarks", response.get_json()["error"])

    def test_predict_requires_enough_visible_hands(self):
        with patch.object(signpal, "sign_model", StubModel()):
            response = signpal.app.test_client().post(
                "/api/predict",
                json={"frames": [[] for _ in range(5)]},
            )

        self.assertEqual(response.status_code, 422)
        self.assertIn("one hand in view", response.get_json()["error"])


if __name__ == "__main__":
    unittest.main()
