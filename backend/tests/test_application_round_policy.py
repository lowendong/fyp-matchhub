"""Application-round policy boundaries and data-preserving schema upgrades."""
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi import HTTPException
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker

from app.db import Base
from app.models.application import StudentFypRanking, StudentOwnProposal
from app.models.deadline_event import AcademicPeriod, AcademicPeriodMembership, DeadlineApplicationReopening, DeadlineEvent, DeadlineScopeState
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.panel_assignment import StudentProjectAllocation
from app.models.user import User, UserRole
from app.routers.deadlines import event_out, list_coordinator_deadlines, list_student_deadlines, save_policy, validate_policy_windows
from app.schemas.deadline_event import DeadlineEventCreate, DeadlineEventUpdate
from app.services.deadline_schema import ensure_deadline_policy_schema
from app.services.application_schema import ensure_ranking_review_schema
from app.services.deadline_policy import (
    EXPIRED_DECISION_REASON, activity_state, current_application_round, enforce_review_activity,
    finalize_expired_applications, policy_key, ranking_locked,
)

NOW = datetime(2026, 10, 2, 12, tzinfo=timezone.utc)


class ApplicationRoundPolicyTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine, autoflush=False)()
        self.addCleanup(self.engine.dispose)
        self.addCleanup(self.db.close)
        self.student = User(first_name="Student", last_name="One", email="student@test.example", password_hash="test", role=UserRole.student)
        self.lecturer = User(first_name="Lecturer", last_name="One", email="lecturer@test.example", password_hash="test", role=UserRole.lecturer)
        self.db.add_all([self.student, self.lecturer, DeadlineScopeState(scope_id=0, revision=0)])
        self.db.flush()
        self.title = FypTitle(lecturer_user_id=self.lecturer.id, title="Original title", status=FypTitleStatus.approved)
        self.db.add(self.title)
        self.db.commit()

    def policy(self, activity, application_round=1, scope=None, opens=None, closes=None):
        event = DeadlineEvent(
            title=f"{activity} round {application_round}", activity_id=activity,
            application_round=application_round, academic_period_id=scope,
            policy_key=policy_key(activity, scope or 0, application_round),
            opens_at=opens or NOW - timedelta(days=1), closes_at=closes or NOW,
        )
        self.db.add(event)
        self.db.commit()
        return event

    def ranking(self, application_round=1, review_status="Pending"):
        item = StudentFypRanking(student_id=self.student.id, fyp_title_id=self.title.id, rank_position=1,
                                 application_round=application_round, review_status=review_status)
        self.db.add(item)
        self.db.commit()
        return item

    def proposal(self, application_round=1, status="Submitted"):
        item = StudentOwnProposal(student_id=self.student.id, lecturer_user_id=self.lecturer.id,
                                  title=f"Student title {application_round}", application_round=application_round, status=status)
        self.db.add(item)
        self.db.commit()
        return item

    def first_reviews(self):
        self.policy("lecturer_ranking_review")
        self.policy("lecturer_proposal_review")

    def test_deadline_boundary_rejects_pending_only_and_is_idempotent(self):
        ranking = self.ranking()
        proposal = self.proposal(status="Under Review")
        # The approved control belongs to another student: an assigned student's
        # pending applications must not receive an automatic cutoff rejection.
        approved_student = User(first_name="Assigned", last_name="Student", email="assigned@test.example", password_hash="test", role=UserRole.student)
        self.db.add(approved_student)
        self.db.flush()
        approved = StudentOwnProposal(student_id=approved_student.id, lecturer_user_id=self.lecturer.id,
                                      title="Confirmed student title", application_round=2, status="Approved")
        self.db.add(approved)
        self.db.commit()
        self.first_reviews()
        self.assertEqual(finalize_expired_applications(self.db, NOW - timedelta(microseconds=1)), 0)
        self.assertEqual(finalize_expired_applications(self.db, NOW), 1)
        self.db.commit()
        self.db.refresh(ranking)
        self.db.refresh(proposal)
        self.assertEqual(ranking.reviewed_at, NOW.replace(tzinfo=None))
        self.assertEqual(ranking.decision_reason, EXPIRED_DECISION_REASON)
        self.assertEqual(ranking.review_status, "Rejected")
        self.assertEqual(proposal.status, "Under Review")
        self.assertIsNone(proposal.reviewed_at)
        self.assertIsNone(proposal.decision_reason)
        self.assertIsNone(proposal.lecturer_response)
        self.assertEqual(approved.status, "Approved")
        self.assertEqual(finalize_expired_applications(self.db, NOW + timedelta(days=1)), 0)

    def test_retired_review_settings_are_hidden_from_both_calendars(self):
        retired = self.policy("lecturer_proposal_review")
        kept = self.policy("student_own_title_submission", closes=NOW + timedelta(days=1))
        self.lecturer.role = UserRole.coordinator
        self.db.commit()
        with patch("app.services.deadline_policy.utc_now", return_value=NOW):
            coordinator = list_coordinator_deadlines(current_user=self.lecturer, db=self.db)
            student = list_student_deadlines(current_user=self.student, db=self.db)
        self.assertEqual([row["id"] for row in coordinator], [kept.id])
        self.assertEqual([row["id"] for row in student], [kept.id])
        self.assertNotIn(retired.id, [row["id"] for row in coordinator])

    def test_retired_review_settings_are_not_accepted_for_creation_or_update(self):
        for schema in (DeadlineEventCreate, DeadlineEventUpdate):
            with self.subTest(schema=schema.__name__), self.assertRaises(ValueError):
                schema(title="Removed review", activity_id="lecturer_proposal_review",
                    opens_at=NOW, closes_at=NOW + timedelta(days=1))

    def test_startup_removes_retired_review_settings_preserving_results_and_audits(self):
        retired = self.policy("lecturer_proposal_review")
        kept = self.policy("student_own_title_submission", closes=NOW + timedelta(days=1))
        proposal = self.proposal(status="Rejected")
        proposal.decision_reason = "Rejected by supervising lecturer."
        self.db.add(DeadlineApplicationReopening(
            deadline_event_id=retired.id, deadline_title=retired.title, activity_id=retired.activity_id,
            application_id=proposal.id, application_round=1, student_user_id=self.student.id,
            previous_decision_reason=EXPIRED_DECISION_REASON, new_closes_at=NOW,
        ))
        self.db.commit()
        retired_id = retired.id
        ensure_deadline_policy_schema(self.engine)
        ensure_deadline_policy_schema(self.engine)
        self.db.expire_all()
        self.assertEqual([row.id for row in self.db.query(DeadlineEvent).all()], [kept.id])
        self.assertEqual(proposal.status, "Rejected")
        self.assertEqual(proposal.decision_reason, "Rejected by supervising lecturer.")
        self.assertEqual(self.db.query(DeadlineApplicationReopening).one().deadline_event_id, retired_id)

    def test_legacy_review_window_does_not_constrain_student_submission_schedule(self):
        self.policy("lecturer_proposal_review", opens=NOW, closes=NOW + timedelta(hours=1))
        candidate = DeadlineEvent(activity_id="student_own_title_submission", application_round=1,
            opens_at=NOW, closes_at=NOW + timedelta(days=1))
        validate_policy_windows(self.db, candidate)

    def test_scoped_review_override_controls_finalization_in_both_rounds(self):
        period = AcademicPeriod(semester="2026", cohort="A", period_key="2026|A")
        self.db.add(period)
        self.db.flush()
        self.db.add(AcademicPeriodMembership(user_id=self.student.id, academic_period_id=period.id))
        self.db.commit()
        first, second = self.ranking(), self.ranking(application_round=2)
        self.policy("lecturer_ranking_review")
        self.policy("lecturer_ranking_review", scope=period.id, closes=NOW + timedelta(hours=1))
        self.policy("lecturer_ranking_review", application_round=2, closes=NOW + timedelta(hours=2))
        self.assertEqual(finalize_expired_applications(self.db, NOW), 0)
        self.assertEqual(finalize_expired_applications(self.db, NOW + timedelta(hours=1)), 1)
        self.assertEqual(first.review_status, "Rejected")
        self.assertEqual(second.review_status, "Pending")
        self.assertEqual(finalize_expired_applications(self.db, NOW + timedelta(hours=2)), 1)

    def test_round_two_requires_only_pathway_one_completed_review_deadline(self):
        self.policy("student_ranking", application_round=2, opens=NOW, closes=NOW + timedelta(days=1))
        self.assertEqual(current_application_round(self.db, self.student.id, NOW), 2)
        self.assertFalse(activity_state(self.db, "student_ranking", self.student.id, NOW)["can_submit"])
        self.policy("lecturer_ranking_review")
        self.assertTrue(activity_state(self.db, "student_ranking", self.student.id, NOW)["can_submit"])
        review = self.policy("lecturer_proposal_review", closes=NOW + timedelta(hours=1))
        self.assertTrue(activity_state(self.db, "student_ranking", self.student.id, NOW)["can_submit"])
        review.closes_at = NOW
        self.db.commit()
        state = activity_state(self.db, "student_ranking", self.student.id, NOW)
        self.assertEqual(state["application_round"], 2)
        self.assertTrue(state["can_submit"])
        own = activity_state(self.db, "student_own_title_submission", self.student.id, NOW)
        self.assertTrue(own["can_submit"])
        self.assertEqual(own["application_round"], 1)

    def test_own_title_window_is_independent_of_ranking_round_and_legacy_policies(self):
        self.policy("student_own_title_submission", closes=NOW - timedelta(hours=1))
        latest = self.policy("student_own_title_submission", application_round=2, opens=NOW, closes=NOW + timedelta(days=1))
        self.assertEqual(current_application_round(self.db, self.student.id, NOW), 1)
        own = activity_state(self.db, "student_own_title_submission", self.student.id, NOW, application_round=2)
        self.assertTrue(own["can_submit"])
        self.assertEqual(own["application_round"], 1)
        self.assertEqual(own["deadline_id"], latest.id)

    def test_pending_ranking_blocks_pathway_switch_until_final_result(self):
        ranking = self.ranking()
        self.assertFalse(activity_state(self.db, "student_own_title_submission", self.student.id, NOW)["can_submit"])
        ranking.review_status = "Rejected"
        self.db.commit()
        self.assertTrue(activity_state(self.db, "student_own_title_submission", self.student.id, NOW)["can_submit"])

    def test_student_calendar_matches_saved_windows_with_a_pending_ranking(self):
        first_ranking = self.policy("student_ranking", opens=NOW - timedelta(days=3), closes=NOW - timedelta(days=2))
        first_review = self.policy("lecturer_ranking_review", opens=first_ranking.closes_at, closes=NOW - timedelta(days=1))
        second_ranking = self.policy("student_ranking", application_round=2, closes=NOW + timedelta(days=1))
        second_review = self.policy("lecturer_ranking_review", application_round=2,
                                    opens=NOW + timedelta(days=1), closes=NOW + timedelta(days=2))
        own_title = self.policy("student_own_title_submission", closes=NOW + timedelta(days=15))
        self.ranking(application_round=2)
        self.lecturer.role = UserRole.coordinator
        self.db.commit()

        def calendar_windows(events):
            return {event["id"]: (event["status"], event["closes_at"]) for event in events}

        with patch("app.services.deadline_policy.utc_now", return_value=NOW):
            coordinator = calendar_windows(list_coordinator_deadlines(current_user=self.lecturer, db=self.db))
            student = calendar_windows(list_student_deadlines(current_user=self.student, db=self.db))
            own_policy = activity_state(self.db, own_title.activity_id, self.student.id)

            self.assertEqual(student, coordinator)
            self.assertEqual(student, {
                first_ranking.id: ("Closed", first_ranking.closes_at),
                first_review.id: ("Closed", first_review.closes_at),
                second_ranking.id: ("Open", second_ranking.closes_at),
                second_review.id: ("Not open yet", second_review.closes_at),
                own_title.id: ("Open", own_title.closes_at),
            })
            self.assertFalse(own_policy["can_submit"])
            self.assertEqual(own_policy["reason"], "You have an active pathway 1 application.")

            saved = save_policy(self.db, own_title, DeadlineEventUpdate(
                title=own_title.title, activity_id=own_title.activity_id,
                opens_at=NOW - timedelta(days=1), closes_at=NOW,
            ))
            student = calendar_windows(list_student_deadlines(current_user=self.student, db=self.db))
            self.assertEqual(student[own_title.id], ("Closed", saved["closes_at"]))

    def test_pathway_two_deadlines_cannot_create_a_second_round(self):
        from pydantic import ValidationError
        for activity in ("student_own_title_submission", "lecturer_proposal_review"):
            with self.assertRaises(ValidationError):
                DeadlineEventUpdate(title=activity, activity_id=activity, application_round=2,
                                    opens_at=NOW, closes_at=NOW + timedelta(days=1))

    def test_legacy_own_title_deadline_can_be_edited_and_previous_window_is_preserved(self):
        previous = self.policy("student_own_title_submission", closes=NOW - timedelta(hours=1))
        latest = self.policy("student_own_title_submission", application_round=2, opens=NOW, closes=NOW + timedelta(days=1))
        payload = DeadlineEventUpdate(title="Own title submission", activity_id=latest.activity_id,
            application_round=1, opens_at=NOW, closes_at=NOW + timedelta(days=2))
        with patch("app.services.deadline_policy.utc_now", return_value=NOW):
            saved = save_policy(self.db, latest, payload)
            student_events = list_student_deadlines(current_user=self.student, db=self.db)
        self.assertFalse(saved["superseded"])
        self.assertTrue(event_out(self.db, previous)["superseded"])
        self.assertEqual([row["id"] for row in student_events], [latest.id])
        self.assertEqual(self.db.query(DeadlineEvent).count(), 2)
        self.assertEqual(previous.closes_at, (NOW - timedelta(hours=1)).replace(tzinfo=None))
        with self.assertRaises(HTTPException) as error:
            save_policy(self.db, DeadlineEvent(), payload)
        self.assertEqual(error.exception.status_code, 409)

    def test_retired_review_deadlines_never_expire_legacy_proposals(self):
        period = AcademicPeriod(semester="2026", cohort="B", period_key="2026|B")
        self.db.add(period)
        self.db.flush()
        self.db.add(AcademicPeriodMembership(user_id=self.student.id, academic_period_id=period.id))
        self.db.commit()
        proposal = self.proposal(application_round=2)
        self.policy("lecturer_proposal_review", closes=NOW - timedelta(hours=1))
        self.policy("lecturer_proposal_review", scope=period.id, closes=NOW + timedelta(hours=1))
        self.assertEqual(finalize_expired_applications(self.db, NOW), 0)
        self.assertEqual(finalize_expired_applications(self.db, NOW + timedelta(days=30)), 0)
        self.assertEqual(proposal.status, "Submitted")
        self.assertIsNone(proposal.decision_reason)

    def test_round_two_does_not_inherit_round_one_ranking_lock(self):
        self.ranking(review_status="Rejected")
        self.db.get(DeadlineScopeState, 0).ranking_locked_at = NOW
        self.db.commit()
        self.first_reviews()
        self.policy("student_ranking", application_round=2, opens=NOW, closes=NOW + timedelta(days=1))
        self.assertTrue(ranking_locked(self.db, 0, 1))
        self.assertFalse(ranking_locked(self.db, 0, 2))
        self.assertTrue(activity_state(self.db, "student_ranking", self.student.id, NOW)["can_submit"])
        self.ranking(application_round=2, review_status="Rejected")
        self.assertTrue(ranking_locked(self.db, 0, 2))

    def test_approved_title_blocks_both_pathways_and_preserves_winning_round(self):
        self.proposal(status="Approved")
        self.first_reviews()
        for activity in ("student_ranking", "student_own_title_submission"):
            self.policy(activity, application_round=2, opens=NOW, closes=NOW + timedelta(days=1))
            self.assertFalse(activity_state(self.db, activity, self.student.id, NOW, application_round=2)["can_submit"])
            self.assertFalse(activity_state(self.db, activity, self.student.id, NOW, application_round=1)["can_submit"])
        self.assertEqual(current_application_round(self.db, self.student.id, NOW), 1)

    def test_saved_later_round_history_prevents_fallback_when_policy_removed(self):
        for application_round in (2, 3):
            with self.subTest(application_round=application_round):
                self.ranking(application_round=application_round, review_status="Rejected")
                self.assertEqual(current_application_round(self.db, self.student.id, NOW), application_round)
                self.assertFalse(activity_state(self.db, "student_ranking", self.student.id, NOW)["can_submit"])
                self.assertFalse(activity_state(
                    self.db, "student_ranking", self.student.id, NOW, application_round=application_round - 1,
                )["can_submit"])

    def test_extending_an_elapsed_review_deadline_keeps_the_published_cutoff_result(self):
        ranking = self.ranking()
        review = self.policy("lecturer_ranking_review")
        payload = DeadlineEventUpdate(title=review.title, activity_id=review.activity_id,
            opens_at=NOW - timedelta(days=1), closes_at=NOW + timedelta(days=1))
        with patch("app.services.deadline_policy.utc_now", return_value=NOW):
            save_policy(self.db, review, payload)
        self.db.refresh(ranking)
        self.assertEqual(ranking.review_status, "Rejected")
        self.assertEqual(ranking.decision_reason, EXPIRED_DECISION_REASON)
        self.assertEqual(ranking.reviewed_at, NOW.replace(tzinfo=None))

    def test_review_uses_student_scope_and_closes_at_exact_boundary(self):
        self.policy("student_ranking")
        self.policy("lecturer_ranking_review", opens=NOW, closes=NOW + timedelta(hours=1))
        for clock, allowed in ((NOW - timedelta(microseconds=1), False), (NOW, True), (NOW + timedelta(hours=1), False)):
            with self.subTest(clock=clock), patch("app.services.deadline_policy.utc_now", return_value=clock):
                if allowed:
                    self.assertTrue(enforce_review_activity(self.db, "lecturer_ranking_review", self.student.id, 1)["can_submit"])
                else:
                    with self.assertRaises(HTTPException) as error:
                        enforce_review_activity(self.db, "lecturer_ranking_review", self.student.id, 1)
                    self.assertEqual(error.exception.status_code, 409)
                self.db.rollback()

    def test_schedule_validation_checks_default_and_scoped_effective_windows(self):
        self.policy("student_ranking", closes=NOW + timedelta(hours=1))
        invalid = DeadlineEvent(activity_id="lecturer_ranking_review", application_round=1, opens_at=NOW, closes_at=NOW + timedelta(hours=2))
        with self.assertRaises(HTTPException):
            validate_policy_windows(self.db, invalid)
        invalid.opens_at = NOW + timedelta(hours=1)
        validate_policy_windows(self.db, invalid)
        self.policy("lecturer_ranking_review", opens=NOW + timedelta(hours=1), closes=NOW + timedelta(hours=2))
        self.policy("lecturer_proposal_review", opens=NOW, closes=NOW + timedelta(hours=3))
        second = DeadlineEvent(activity_id="student_ranking", application_round=2,
                               academic_period_id=99, opens_at=NOW + timedelta(hours=1), closes_at=NOW + timedelta(days=1))
        with self.assertRaises(HTTPException):
            validate_policy_windows(self.db, second)
        second.opens_at = NOW + timedelta(hours=2)
        validate_policy_windows(self.db, second)


class ApplicationRoundMigrationTest(unittest.TestCase):
    def test_legacy_rows_allocation_references_indexes_and_triggers_survive_twice(self):
        engine = create_engine("sqlite:///:memory:")
        self.addCleanup(engine.dispose)
        with engine.begin() as connection:
            connection.exec_driver_sql("PRAGMA foreign_keys=ON")
            connection.exec_driver_sql("CREATE TABLE users (id INTEGER PRIMARY KEY)")
            connection.exec_driver_sql("CREATE TABLE fyp_titles (id INTEGER PRIMARY KEY)")
            connection.exec_driver_sql("INSERT INTO users VALUES (1), (2)")
            connection.exec_driver_sql("INSERT INTO fyp_titles VALUES (1)")
            connection.exec_driver_sql("""CREATE TABLE student_fyp_rankings (
                id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES users(id),
                fyp_title_id INTEGER NOT NULL REFERENCES fyp_titles(id), rank_position INTEGER NOT NULL,
                submitted_at DATETIME, UNIQUE(student_id, rank_position), UNIQUE(student_id, fyp_title_id))""")
            connection.exec_driver_sql("""CREATE TABLE student_own_proposals (
                id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES users(id),
                lecturer_user_id INTEGER NOT NULL REFERENCES users(id), title TEXT,
                UNIQUE(student_id, lecturer_user_id))""")
            connection.exec_driver_sql("CREATE TABLE allocation_refs (id INTEGER PRIMARY KEY, proposal_id INTEGER REFERENCES student_own_proposals(id))")
            connection.exec_driver_sql("CREATE INDEX ix_legacy_ranking_title ON student_fyp_rankings (fyp_title_id)")
            connection.exec_driver_sql("CREATE TABLE migration_audit (proposal_id INTEGER)")
            connection.exec_driver_sql("CREATE TRIGGER proposal_audit AFTER INSERT ON student_own_proposals BEGIN INSERT INTO migration_audit VALUES (NEW.id); END")
            connection.exec_driver_sql("INSERT INTO student_fyp_rankings VALUES (41, 1, 1, 1, '2026-10-01')")
            connection.exec_driver_sql("INSERT INTO student_own_proposals VALUES (71, 1, 2, 'Original proposal')")
            connection.exec_driver_sql("INSERT INTO allocation_refs VALUES (1, 71)")
        ensure_ranking_review_schema(engine)
        ensure_ranking_review_schema(engine)
        with engine.begin() as connection:
            self.assertEqual(connection.exec_driver_sql("PRAGMA foreign_keys").scalar(), 1)
            self.assertEqual(connection.exec_driver_sql("PRAGMA foreign_key_check").all(), [])
            self.assertEqual(connection.exec_driver_sql("SELECT application_round, review_status FROM student_fyp_rankings WHERE id=41").one(), (1, "Pending"))
            self.assertEqual(connection.exec_driver_sql("SELECT application_round, title FROM student_own_proposals WHERE id=71").one(), (1, "Original proposal"))
            self.assertEqual(connection.exec_driver_sql("SELECT proposal_id FROM allocation_refs").scalar(), 71)
            connection.exec_driver_sql("INSERT INTO student_fyp_rankings (student_id, fyp_title_id, rank_position, application_round) VALUES (1, 1, 1, 2)")
            connection.exec_driver_sql("INSERT INTO student_own_proposals (id, student_id, lecturer_user_id, application_round) VALUES (72, 1, 2, 2)")
            self.assertEqual(connection.exec_driver_sql("SELECT proposal_id FROM migration_audit ORDER BY proposal_id").all(), [(71,), (72,)])
            with self.assertRaises(IntegrityError):
                connection.exec_driver_sql("INSERT INTO student_fyp_rankings (student_id, fyp_title_id, rank_position, application_round) VALUES (1, 1, 1, 2)")
            with self.assertRaises(IntegrityError):
                connection.exec_driver_sql("INSERT INTO student_own_proposals (student_id, lecturer_user_id, application_round) VALUES (1, 2, 2)")
        self.assertIn("ix_legacy_ranking_title", {item["name"] for item in inspect(engine).get_indexes("student_fyp_rankings")})


if __name__ == "__main__":
    unittest.main()
