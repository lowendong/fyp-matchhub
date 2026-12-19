import sys
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, call, patch

from app.services.topic_similarity import TopicReviewError, _load_topic_model, get_topic_model


class TopicModelLoadingTest(unittest.TestCase):
    def setUp(self):
        _load_topic_model.cache_clear()
        self.addCleanup(_load_topic_model.cache_clear)
        self.loader = Mock()
        module = SimpleNamespace(SentenceTransformer=self.loader)
        modules = patch.dict(sys.modules, {"sentence_transformers": module})
        modules.start()
        self.addCleanup(modules.stop)
        settings = patch("app.services.topic_similarity.get_settings", return_value=SimpleNamespace(
            small_host_mode=False, topic_similarity_model="sentence-transformers/test-model"))
        settings.start()
        self.addCleanup(settings.stop)

    def test_cached_model_loads_without_network_and_is_reused(self):
        model = get_topic_model()
        self.assertIs(model, self.loader.return_value)
        self.assertIs(get_topic_model(), model)
        self.loader.assert_called_once_with("sentence-transformers/test-model", local_files_only=True)

    def test_missing_local_model_downloads_normally(self):
        model = object()
        self.loader.side_effect = [OSError("Model files are not cached"), model]
        self.assertIs(get_topic_model(), model)
        self.assertEqual(self.loader.call_args_list, [
            call("sentence-transformers/test-model", local_files_only=True),
            call("sentence-transformers/test-model"),
        ])

    def test_runtime_failure_is_logged_and_approval_stays_blocked(self):
        failure = RuntimeError("Model runtime is unavailable")
        self.loader.side_effect = failure
        with self.assertLogs("app.services.topic_similarity", level="ERROR") as logs:
            with self.assertRaises(TopicReviewError) as raised:
                get_topic_model()
        self.assertIs(raised.exception.__cause__, failure)
        self.assertIn("Model runtime is unavailable", logs.output[0])
        self.assertIn("Failed to load SBERT model", logs.output[0])
        self.assertEqual(self.loader.call_count, 1)

    def test_failed_download_can_recover_on_next_attempt(self):
        failure = OSError("Model Hub is unreachable")
        model = object()
        self.loader.side_effect = [OSError("Empty cache"), failure, model]
        with self.assertLogs("app.services.topic_similarity", level="ERROR"):
            with self.assertRaises(TopicReviewError) as raised:
                get_topic_model()
        self.assertIs(raised.exception.__cause__, failure)
        self.assertIs(get_topic_model(), model)
        self.assertEqual(self.loader.call_count, 3)

    def test_missing_dependency_reports_the_original_import_error(self):
        with patch.dict(sys.modules, {"sentence_transformers": None}):
            with self.assertLogs("app.services.topic_similarity", level="ERROR"):
                with self.assertRaises(TopicReviewError) as raised:
                    get_topic_model()
        self.assertIsInstance(raised.exception.__cause__, ModuleNotFoundError)
        self.loader.assert_not_called()


if __name__ == "__main__":
    unittest.main()
