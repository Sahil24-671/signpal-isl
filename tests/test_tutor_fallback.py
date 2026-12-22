import os
import unittest
from unittest.mock import patch

from backend import app as signpal


class TemporaryProviderError(Exception):
    status_code = 503


class RateLimitProviderError(Exception):
    status_code = 429


class TutorFallbackTests(unittest.TestCase):
    def test_tries_openai_when_anthropic_is_temporarily_unavailable(self):
        with (
            patch.object(signpal, "anthropic_client", object()),
            patch.object(signpal, "openai_client", object()),
            patch.object(
                signpal,
                "generate_anthropic_reply",
                side_effect=TemporaryProviderError("overloaded"),
            ),
            patch.object(signpal, "generate_openai_reply", return_value="Try again gently."),
        ):
            response = signpal.app.test_client().post(
                "/api/tutor",
                json={"messages": [{"role": "user", "content": "How do I practise?"}]},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json(), {"reply": "Try again gently."})

    def test_explains_when_no_tutor_provider_key_is_configured(self):
        with (
            patch.dict(os.environ, {"ANTHROPIC_API_KEY": "", "OPENAI_API_KEY": ""}),
            patch.object(signpal, "anthropic_client", None),
            patch.object(signpal, "openai_client", None),
        ):
            response = signpal.app.test_client().post(
                "/api/tutor",
                json={"messages": [{"role": "user", "content": "Hello"}]},
            )

        self.assertEqual(response.status_code, 503)
        self.assertIn("ANTHROPIC_API_KEY", response.get_json()["error"])
        self.assertIn("OPENAI_API_KEY", response.get_json()["error"])

    def test_reports_rate_limit_or_credit_exhaustion_after_all_providers_fail(self):
        with (
            patch.dict(os.environ, {"ANTHROPIC_API_KEY": "test-key", "OPENAI_API_KEY": "test-key"}),
            patch.object(signpal, "anthropic_client", None),
            patch.object(signpal, "anthropic_client_error", ImportError("SDK unavailable")),
            patch.object(signpal, "openai_client", object()),
            patch.object(
                signpal,
                "generate_openai_reply",
                side_effect=RateLimitProviderError("no credits"),
            ),
        ):
            response = signpal.app.test_client().post(
                "/api/tutor",
                json={"messages": [{"role": "user", "content": "Hello"}]},
            )

        self.assertEqual(response.status_code, 503)
        error = response.get_json()["error"]
        self.assertIn("Anthropic SDK failed to load", error)
        self.assertIn("OpenAI: rate-limited or out of API credits", error)


if __name__ == "__main__":
    unittest.main()
