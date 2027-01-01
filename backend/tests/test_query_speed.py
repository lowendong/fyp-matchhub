"""Pages must not need more database queries when there are more rows.

These tests use isolated in-memory databases and never load the AI model.
"""
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.models.application import StudentFypRanking
from app.models.deadline_event import DeadlineEvent
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.message import ChatMessage, Conversation, ConversationParticipant, MessageAttachment
from app.models.panel_assignment import StudentProjectAllocation
from app.models.user import User, UserRole
from app.routers import messages
from app.routers.auth import get_current_user
from app.services import allocation_engine, deadline_policy
from app.services.result_cache import ResultCache

NOW = datetime(2026, 10, 5, 4, tzinfo=timezone.utc)


class DatabaseTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine)()
        self.queries = 0
        event.listen(self.engine, "before_cursor_execute", self.add_query)
        self.addCleanup(self.engine.dispose)
        self.addCleanup(self.db.close)

    def add_query(self, *args):
        self.queries += 1

    def count(self, action):
        self.db.commit()
        self.db.expire_all()
        self.queries = 0
        result = action()
        return self.queries, result

    def add(self, row):
        self.db.add(row)
        self.db.flush()
        return row

    def user(self, name, role=UserRole.student):
        return self.add(User(first_name=name, last_name="Test", email=f"{name}@speed.test",
                             role=role, password_hash="test"))


class MessageSpeedTest(DatabaseTest):
    def setUp(self):
        super().setUp()
        self.me = self.user("Ali")
        self.friend = self.user("Bala", UserRole.lecturer)
        self.stranger = self.user("Chen")
        self.actor = self.me
        app = FastAPI()
        app.include_router(messages.router)
        app.dependency_overrides[get_db] = lambda: self.db
        app.dependency_overrides[get_current_user] = lambda: self.actor
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def chat(self, message_count, last_body="hello"):
        chat = self.add(Conversation(is_group=False, created_by_user_id=self.me.id))
        for user in (self.me, self.friend):
            self.add(ConversationParticipant(conversation_id=chat.id, user_id=user.id))
        rows = [
            self.add(ChatMessage(
                conversation_id=chat.id,
                sender_user_id=(self.friend if index % 2 else self.me).id,
                body=last_body if index == message_count - 1 else f"message {index}",
            ))
            for index in range(message_count)
        ]
        return chat, rows

    def test_long_chat_needs_no_more_queries_than_a_short_chat(self):
        short, _ = self.chat(4)
        long, _ = self.chat(120)
        few, _ = self.count(lambda: self.client.get(f"/messages/conversations/{short.id}/messages"))
        many, response = self.count(lambda: self.client.get(f"/messages/conversations/{long.id}/messages"))
        self.assertEqual(len(response.json()), 120)
        self.assertEqual(few, many)

    def test_message_details_are_correct(self):
        chat, rows = self.chat(4)
        self.add(MessageAttachment(message_id=rows[1].id, original_filename="plan.pdf",
                                   stored_filename="a", file_path="a", size_bytes=1))
        self.db.query(ConversationParticipant).filter_by(
            conversation_id=chat.id, user_id=self.friend.id,
        ).update({"last_read_message_id": rows[0].id})
        self.db.commit()
        result = self.client.get(f"/messages/conversations/{chat.id}/messages").json()
        self.assertEqual([row["id"] for row in result], [row.id for row in rows])
        self.assertEqual([row["sender"]["id"] for row in result],
                         [self.me.id, self.friend.id, self.me.id, self.friend.id])
        self.assertEqual([len(row["attachments"]) for row in result], [0, 1, 0, 0])
        # Bala read only the first message. Ali has just opened the chat.
        self.assertEqual([row["read_by_count"] for row in result], [1, 1, 0, 1])
        self.assertEqual({row["participant_count"] for row in result}, {2})

    def test_only_new_messages_can_be_loaded(self):
        chat, rows = self.chat(6)
        self.db.commit()
        result = self.client.get(f"/messages/conversations/{chat.id}/messages?after_id={rows[3].id}").json()
        self.assertEqual([row["id"] for row in result], [rows[4].id, rows[5].id])

    def test_more_chats_need_no_more_queries(self):
        self.chat(2)
        few, _ = self.count(lambda: self.client.get("/messages/conversations"))
        few_unread, _ = self.count(lambda: self.client.get("/messages/unread-count"))
        for _ in range(8):
            self.chat(2)
        many, response = self.count(lambda: self.client.get("/messages/conversations"))
        many_unread, unread = self.count(lambda: self.client.get("/messages/unread-count"))
        self.assertEqual(len(response.json()), 9)
        self.assertEqual({row["unread_count"] for row in response.json()}, {1})
        self.assertEqual(unread.json()["unread_count"], 9)
        self.assertEqual((few, few_unread), (many, many_unread))

    def test_chat_list_shows_the_file_name_when_there_is_no_text(self):
        chat, rows = self.chat(2, last_body=None)
        for name in ("first.pdf", "second.pdf"):
            self.add(MessageAttachment(message_id=rows[-1].id, original_filename=name,
                                       stored_filename=name, file_path=name, size_bytes=1))
        empty, _ = self.chat(0)
        self.db.commit()
        result = {row["id"]: row for row in self.client.get("/messages/conversations").json()}
        self.assertEqual(result[chat.id]["last_message"], "Shared file: first.pdf")
        self.assertEqual((result[empty.id]["last_message"], result[empty.id]["unread_count"]), ("", 0))

    def test_a_stranger_still_cannot_read_the_chat(self):
        chat, _ = self.chat(2)
        self.db.commit()
        self.actor = self.stranger
        self.assertEqual(self.client.get(f"/messages/conversations/{chat.id}/messages").status_code, 403)
        self.assertEqual(self.client.get("/messages/conversations").json(), [])
        self.assertEqual(self.client.get("/messages/unread-count").json()["unread_count"], 0)


class DeadlineSpeedTest(DatabaseTest):
    def setUp(self):
        super().setUp()
        self.lecturer = self.user("Lecturer", UserRole.lecturer)
        self.title = self.add(FypTitle(lecturer_user_id=self.lecturer.id, title="Project", quota=99,
                                       status=FypTitleStatus.approved))
        self.number = 0

    def student(self, status, application_round=1, allocated=False):
        self.number += 1
        student = self.user(f"Student{self.number}")
        ranking = self.add(StudentFypRanking(
            student_id=student.id, fyp_title_id=self.title.id, rank_position=1, review_status=status,
            application_round=application_round, submitted_at=NOW - timedelta(days=9),
        ))
        if allocated:
            self.add(StudentProjectAllocation(
                student_user_id=student.id, supervisor_user_id=self.lecturer.id, source_type="ranked_title",
                fyp_title_id=self.title.id, project_title="Project", selected_rank=1,
                allocated_at=NOW - timedelta(days=8),
            ))
        return student, ranking

    def deadline(self, activity, application_round, *, opens, closes):
        return self.add(DeadlineEvent(
            title="Deadline", activity_id=activity, application_round=application_round,
            policy_key=deadline_policy.policy_key(activity, 0, application_round),
            opens_at=NOW + timedelta(days=opens), closes_at=NOW + timedelta(days=closes),
        ))

    def sweep(self):
        return self.count(lambda: deadline_policy.finalize_expired_applications(self.db, NOW))

    def test_confirmed_students_add_no_queries(self):
        self.student("Approved", allocated=True)
        few, _ = self.sweep()
        for _ in range(20):
            self.student("Approved", allocated=True)
        many, changed = self.sweep()
        self.assertEqual((few, changed), (many, 0))

    def test_waiting_students_add_no_queries(self):
        self.deadline("lecturer_ranking_review", 1, opens=-9, closes=-1)
        self.student("Pending", application_round=2)
        few, _ = self.sweep()
        for _ in range(20):
            self.student("Pending", application_round=2)
        many, changed = self.sweep()
        self.assertEqual((few, changed), (many, 0))

    def test_an_unfinished_confirmed_student_is_still_corrected(self):
        _, finished = self.student("Approved", allocated=True)
        _, unfinished = self.student("Pending", allocated=True)
        self.assertEqual(self.sweep()[1], 0)  # The deadline part changes nothing.
        self.db.commit()
        self.assertEqual((finished.review_status, unfinished.review_status), ("Approved", "Approved"))

    def test_bulk_rounds_equal_the_single_student_version(self):
        self.deadline("student_ranking", 2, opens=-1, closes=5)
        self.deadline("student_ranking", 3, opens=1, closes=5)
        students = [
            self.student("Pending")[0], self.student("Rejected", application_round=3)[0],
            self.student("Approved")[0], self.student("Approved", allocated=True)[0], self.user("New"),
        ]
        ids = [student.id for student in students]
        rounds = deadline_policy.current_application_rounds(self.db, ids, NOW)
        self.assertEqual([rounds[item] for item in ids], [2, 3, 1, 1, 2])
        self.assertEqual(rounds, {item: deadline_policy.current_application_round(self.db, item, NOW) for item in ids})


class SavedResultTest(unittest.TestCase):
    def setUp(self):
        for cache in (allocation_engine.GA_CACHE, allocation_engine.SUITABILITY_CACHE):
            cache.clear()
            self.addCleanup(cache.clear)

    def ga_input(self, first=80, second=60, quota=1):
        students = [
            {"student_id": number, "choices": [{"fyp_title_id": 1, "rank_position": 1}]} for number in (1, 2)
        ]
        scores = {
            (number, 1): {"selection_score": score, "allocation_score": score, "choice_score": 100}
            for number, score in ((1, first), (2, second))
        }
        return students, {1: {"fyp_title_id": 1, "quota": quota}}, scores

    def test_ga_result_is_reused_only_for_the_same_input(self):
        real = allocation_engine.run_genetic_algorithm_with_confidence
        with patch.object(allocation_engine, "run_genetic_algorithm_with_confidence", side_effect=real) as ga:
            first = allocation_engine.run_or_reuse_genetic_algorithm(*self.ga_input())
            expected = list(first[0])
            first[0].clear()  # Changing a returned answer must not change the saved one.
            again = allocation_engine.run_or_reuse_genetic_algorithm(*self.ga_input())
            self.assertEqual((ga.call_count, again[0], expected), (1, [1, None], [1, None]))
            better = allocation_engine.run_or_reuse_genetic_algorithm(*self.ga_input(second=90))
            self.assertEqual((ga.call_count, better[0]), (2, [None, 1]))
            bigger = allocation_engine.run_or_reuse_genetic_algorithm(*self.ga_input(quota=2))
            self.assertEqual((ga.call_count, bigger[0]), (3, [1, 1]))

    def test_suitability_is_calculated_again_after_a_profile_or_title_change(self):
        def profile(skills):
            return SimpleNamespace(**{**dict.fromkeys(allocation_engine.STUDENT_INPUT_FIELDS),
                                      "technical_skills": skills})

        def project(skills):
            return SimpleNamespace(**{**dict.fromkeys(allocation_engine.PROJECT_INPUT_FIELDS),
                                      "id": 1, "title": "Project", "required_skills": skills})

        with patch.object(allocation_engine, "calculate_suitability",
                          side_effect=lambda *_: {"suitability_score": 70}) as calculate:
            for student, title, calls in (
                ("Python", "Python", 1), ("Python", "Python", 1), ("Java", "Python", 2), ("Java", "Java", 3),
            ):
                allocation_engine.calculate_pair_suitability(profile(student), project(title))
                self.assertEqual(calculate.call_count, calls)

        with patch.object(allocation_engine, "calculate_suitability", side_effect=RuntimeError("busy")) as calculate:
            for calls in (1, 2):  # A fallback score is never saved.
                allocation_engine.calculate_pair_suitability(profile("SQL"), project("SQL"))
                self.assertEqual(calculate.call_count, calls)

    def test_oldest_answer_is_removed_when_the_store_is_full(self):
        cache = ResultCache(max_items=2)
        for key in ("a", "b"):
            cache.set(key, key)
        cache.get("a")
        cache.set("c", "c")
        self.assertEqual([cache.get(key) for key in "abc"], ["a", None, "c"])


if __name__ == "__main__":
    unittest.main()
