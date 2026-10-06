"""Confirmed allocation results remain consistent in isolated in-memory databases.

These tests construct their own FastAPI app. They never import app.main, seed
demo records, or connect to the configured application database.
"""
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.models.application import StudentFypRanking, StudentOwnProposal
from app.models.deadline_event import DeadlineEvent
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.panel_assignment import StudentProjectAllocation
from app.models.user import User, UserRole
from app.routers import application
from app.routers.auth import get_current_user
from app.services import deadline_policy


NOW = datetime(2026, 10, 5, 4, tzinfo=timezone.utc)
ALLOCATED_AT = NOW - timedelta(days=2)
CUTOFF = NOW - timedelta(days=1)
EXPIRED = deadline_policy.EXPIRED_DECISION_REASON


class ConfirmedAllocationReconciliationTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            'sqlite:///:memory:', connect_args={'check_same_thread': False}, poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine, autoflush=False)()
        self.student = self.user('Student', UserRole.student)
        self.other_student = self.user('OtherStudent', UserRole.student)
        self.lecturer = self.user('Lecturer', UserRole.lecturer)
        self.other_lecturer = self.user('OtherLecturer', UserRole.lecturer)
        self.title = self.title_row('Confirmed project')
        self.other_title = self.title_row('Competing project')
        self.third_title = self.title_row('Another competing project')
        self.db.commit()
        self.actor = self.student
        app = FastAPI()
        app.include_router(application.router, prefix='/api')
        app.dependency_overrides[get_db] = lambda: self.db
        app.dependency_overrides[get_current_user] = lambda: self.actor
        self.client = TestClient(app)
        clock = patch('app.services.deadline_policy.utc_now', return_value=NOW)
        clock.start()
        self.addCleanup(clock.stop)

    def tearDown(self):
        self.client.close()
        self.db.close()
        self.engine.dispose()

    def user(self, name, role):
        row = User(first_name=name, last_name='Test', email=f'{name}@reconcile.test',
                   role=role, password_hash='test')
        self.db.add(row)
        self.db.flush()
        return row

    def title_row(self, name):
        row = FypTitle(lecturer_user_id=self.lecturer.id, title=name, quota=2,
                       allocated_count=1, status=FypTitleStatus.approved)
        self.db.add(row)
        self.db.flush()
        return row

    def rank(self, *, student=None, title=None, position=1, number=1,
             status='Pending', reason=None, reviewed=None):
        row = StudentFypRanking(
            student_id=(student or self.student).id, fyp_title_id=(title or self.title).id,
            rank_position=position, application_round=number, review_status=status,
            decision_reason=reason, reviewed_at=reviewed,
            submitted_at=ALLOCATED_AT - timedelta(minutes=1),
        )
        self.db.add(row)
        self.db.flush()
        return row

    def proposal(self, *, student=None, lecturer=None, status='Submitted',
                 reason=None, response=None, reviewed=None, number=1):
        row = StudentOwnProposal(
            student_id=(student or self.student).id,
            lecturer_user_id=(lecturer or self.lecturer).id, application_round=number,
            title='A student proposed project', description='Existing project scope',
            expected_outcome='A tested prototype', status=status,
            decision_reason=reason, lecturer_response=response, reviewed_at=reviewed,
            submitted_at=ALLOCATED_AT - timedelta(minutes=1),
        )
        self.db.add(row)
        self.db.flush()
        return row

    def allocate(self, *, student=None, title=None, proposal=None, active=True,
                 reference='Round 1 · Ranked title · Choice 1 allocated', selected_rank=1):
        row = StudentProjectAllocation(
            student_user_id=(student or self.student).id, supervisor_user_id=self.lecturer.id,
            source_type='own_proposal' if proposal else 'ranked_title',
            fyp_title_id=None if proposal else (title or self.title).id,
            own_proposal_id=proposal.id if proposal else None,
            project_title=proposal.title if proposal else (title or self.title).title,
            selected_rank=None if proposal else selected_rank,
            source_reference='Own title · supervisor accepted' if proposal else reference,
            is_active=active, allocated_at=ALLOCATED_AT,
        )
        self.db.add(row)
        self.db.flush()
        return row

    def review_deadline(self, activity='lecturer_ranking_review', *, closes=CUTOFF, number=1):
        row = DeadlineEvent(
            title='Lecturer decisions', activity_id=activity, application_round=number,
            policy_key=deadline_policy.policy_key(activity, 0, number),
            opens_at=NOW - timedelta(days=4), closes_at=closes,
        )
        self.db.add(row)
        self.db.flush()
        return row

    def reconcile(self, student_ids=None):
        self.db.commit()
        changed = deadline_policy.reconcile_confirmed_application_results(self.db, student_ids)
        self.db.commit()
        self.db.expire_all()
        return changed

    def assert_decision(self, row, status, reason):
        status_value = row.review_status if isinstance(row, StudentFypRanking) else row.status
        self.assertEqual(status_value, status)
        self.assertEqual(row.decision_reason, reason)
        self.assertEqual(deadline_policy.aware(row.reviewed_at), ALLOCATED_AT)

    def allocation_snapshot(self):
        self.db.flush()
        return [tuple(getattr(row, column.name) for column in StudentProjectAllocation.__table__.columns)
                for row in self.db.query(StudentProjectAllocation).order_by(StudentProjectAllocation.id)]

    def title_snapshot(self):
        return [(row.id, row.quota, row.allocated_count, row.status, row.title)
                for row in self.db.query(FypTitle).order_by(FypTitle.id)]

    def test_expired_deadline_preserves_assigned_winner_and_closes_competing_pending_choice(self):
        winner = self.rank()
        competitor = self.rank(title=self.other_title, position=2)
        self.allocate()
        self.review_deadline()
        self.db.commit()

        expired = deadline_policy.finalize_expired_applications(self.db, NOW)
        self.db.commit()
        self.db.expire_all()

        self.assertEqual(expired, 0)
        self.assert_decision(winner, 'Approved', deadline_policy.CONFIRMED_ALLOCATION_REASON)
        self.assert_decision(competitor, 'Rejected', deadline_policy.ASSIGNED_ELSEWHERE_REASON)

    def test_future_deadline_still_repairs_saved_expiry_before_finalizer_early_return(self):
        winner = self.rank(status='Rejected', reason=EXPIRED, reviewed=CUTOFF)
        self.allocate()
        self.review_deadline(closes=NOW + timedelta(days=1))
        self.db.commit()

        self.assertEqual(deadline_policy.finalize_expired_applications(self.db, NOW), 0)
        self.db.commit()
        self.db.expire_all()

        self.assert_decision(winner, 'Approved', deadline_policy.CONFIRMED_ALLOCATION_REASON)

    def test_old_deadline_messages_still_reconcile_with_confirmed_allocations(self):
        old_reason = 'Decision deadline passed without a lecturer decision.'
        winner = self.rank(status='Rejected', reason=old_reason, reviewed=CUTOFF)
        opposite = self.proposal(status='Rejected', reason=old_reason, response=old_reason, reviewed=CUTOFF)
        self.allocate()
        self.assertEqual(self.reconcile(), 2)
        self.assert_decision(winner, 'Approved', 'Assignment confirmed.')
        self.assert_decision(opposite, 'Rejected', 'Another title has been assigned.')
        self.assertEqual(opposite.lecturer_response, 'Another title has been assigned.')

    def test_repairs_legacy_unique_winner_and_auto_expired_competitors_without_changing_allocations(self):
        winner = self.rank(status='Rejected', reason=EXPIRED, reviewed=CUTOFF)
        competitor = self.rank(title=self.other_title, position=2, status='Rejected', reason=EXPIRED, reviewed=CUTOFF)
        opposite = self.proposal(status='Rejected', reason=EXPIRED, response=EXPIRED, reviewed=CUTOFF)
        self.allocate(reference='Ranked title · Choice 1 allocated')
        self.db.commit()
        allocations_before = self.allocation_snapshot()
        titles_before = self.title_snapshot()

        self.assertEqual(self.reconcile(), 3)

        self.assert_decision(winner, 'Approved', deadline_policy.CONFIRMED_ALLOCATION_REASON)
        self.assert_decision(competitor, 'Rejected', deadline_policy.ASSIGNED_ELSEWHERE_REASON)
        self.assert_decision(opposite, 'Rejected', deadline_policy.ASSIGNED_ELSEWHERE_REASON)
        self.assertEqual(opposite.lecturer_response, deadline_policy.ASSIGNED_ELSEWHERE_REASON)
        self.assertEqual(self.allocation_snapshot(), allocations_before)
        self.assertEqual(self.title_snapshot(), titles_before)
        self.assertEqual(self.reconcile(), 0)

    def test_inactive_allocation_does_not_repair_expired_result_or_block_normal_expiry(self):
        saved_expiry = self.rank(status='Rejected', reason=EXPIRED, reviewed=CUTOFF)
        pending = self.rank(title=self.other_title, position=2)
        self.allocate(active=False)
        self.review_deadline()

        self.assertEqual(self.reconcile(), 0)
        self.assertEqual(saved_expiry.review_status, 'Rejected')
        self.assertEqual(saved_expiry.decision_reason, EXPIRED)
        self.assertEqual(deadline_policy.finalize_expired_applications(self.db, NOW), 1)
        self.db.commit()
        self.db.refresh(pending)
        self.assertEqual(pending.review_status, 'Rejected')
        self.assertEqual(pending.decision_reason, EXPIRED)

    def test_own_proposal_allocation_restores_winner_and_closes_all_unfinalized_statuses(self):
        winner = self.proposal(status='Rejected', reason=EXPIRED, response=EXPIRED, reviewed=CUTOFF)
        competing = self.proposal(lecturer=self.other_lecturer, status='Under Review', response='Existing lecturer note')
        ranking = self.rank(status='Rejected', reason=EXPIRED, reviewed=CUTOFF)
        self.allocate(proposal=winner)

        self.assertEqual(self.reconcile(), 3)

        self.assert_decision(winner, 'Approved', deadline_policy.CONFIRMED_ALLOCATION_REASON)
        self.assertEqual(winner.lecturer_response, deadline_policy.CONFIRMED_ALLOCATION_REASON)
        self.assert_decision(competing, 'Rejected', deadline_policy.ASSIGNED_ELSEWHERE_REASON)
        self.assertEqual(competing.lecturer_response, 'Existing lecturer note')
        self.assert_decision(ranking, 'Rejected', deadline_policy.ASSIGNED_ELSEWHERE_REASON)

    def test_assigned_own_proposal_is_not_expired_at_closed_review_window(self):
        winner = self.proposal(status='Pending', response='Original scope discussion')
        self.allocate(proposal=winner)
        self.review_deadline('lecturer_proposal_review')
        self.db.commit()

        self.assertEqual(deadline_policy.finalize_expired_applications(self.db, NOW), 0)
        self.db.commit()
        self.db.expire_all()

        self.assert_decision(winner, 'Approved', deadline_policy.CONFIRMED_ALLOCATION_REASON)
        self.assertEqual(winner.lecturer_response, 'Original scope discussion')

    def test_submitted_and_revision_requested_competitors_are_closed(self):
        winner = self.rank()
        submitted = self.proposal(status='Submitted')
        revision = self.proposal(lecturer=self.other_lecturer, status='Revision Requested', response='Please clarify scope')
        self.allocate()

        self.assertEqual(self.reconcile(), 3)
        self.assertEqual(winner.review_status, 'Approved')
        self.assert_decision(submitted, 'Rejected', deadline_policy.ASSIGNED_ELSEWHERE_REASON)
        self.assert_decision(revision, 'Rejected', deadline_policy.ASSIGNED_ELSEWHERE_REASON)
        self.assertEqual(revision.lecturer_response, 'Please clarify scope')

    def test_manual_decisions_and_their_timestamps_are_preserved(self):
        winner = self.rank(status='Approved', reason='Approved by supervising lecturer.', reviewed=ALLOCATED_AT)
        rejected = self.rank(title=self.other_title, position=2, status='Rejected', reason='Rejected by supervising lecturer.', reviewed=CUTOFF)
        approved = self.proposal(status='Approved', reason='Manually approved elsewhere', response='Lecturer approval note', reviewed=CUTOFF)
        rejected_proposal = self.proposal(lecturer=self.other_lecturer, status='Rejected', reason='Project scope unsuitable', response='Please choose a different scope', reviewed=CUTOFF)
        self.allocate()
        self.db.commit()
        before = [(row.id, row.decision_reason, row.reviewed_at) for row in (winner, rejected, approved, rejected_proposal)]

        self.assertEqual(self.reconcile(), 0)

        self.assertEqual([(row.id, row.decision_reason, row.reviewed_at) for row in (winner, rejected, approved, rejected_proposal)], before)
        self.assertEqual(winner.review_status, 'Approved')
        self.assertEqual(rejected.review_status, 'Rejected')
        self.assertEqual(approved.status, 'Approved')
        self.assertEqual(rejected_proposal.status, 'Rejected')
        self.assertEqual(approved.lecturer_response, 'Lecturer approval note')
        self.assertEqual(rejected_proposal.lecturer_response, 'Please choose a different scope')

    def test_manual_rejection_of_matching_application_is_not_overwritten(self):
        winner = self.rank(status='Rejected', reason='Rejected by supervising lecturer.', reviewed=CUTOFF)
        self.allocate()

        self.assertEqual(self.reconcile(), 0)
        self.assertEqual(winner.review_status, 'Rejected')
        self.assertEqual(winner.decision_reason, 'Rejected by supervising lecturer.')
        self.assertEqual(deadline_policy.aware(winner.reviewed_at), CUTOFF)

    def test_explicit_allocation_round_disambiguates_same_title_across_rounds(self):
        first_round = self.rank(status='Rejected', reason=EXPIRED, reviewed=CUTOFF)
        winner = self.rank(number=2, status='Rejected', reason=EXPIRED, reviewed=CUTOFF)
        competitor = self.rank(number=2, title=self.other_title, position=2)
        self.allocate(reference='Round 2 · Ranked title · Choice 1 allocated')

        self.reconcile()

        self.assert_decision(winner, 'Approved', deadline_policy.CONFIRMED_ALLOCATION_REASON)
        self.assert_decision(first_round, 'Rejected', deadline_policy.ASSIGNED_ELSEWHERE_REASON)
        self.assert_decision(competitor, 'Rejected', deadline_policy.ASSIGNED_ELSEWHERE_REASON)
        self.assertEqual(self.db.query(StudentFypRanking).filter_by(review_status='Approved').count(), 1)

    def test_ambiguous_legacy_rounds_are_not_guessed(self):
        first_round = self.rank(status='Rejected', reason=EXPIRED, reviewed=CUTOFF)
        second_round = self.rank(number=2, status='Rejected', reason=EXPIRED, reviewed=CUTOFF)
        competitor = self.rank(title=self.other_title, position=2)
        self.allocate(reference='Ranked title · Choice 1 allocated')

        self.reconcile()

        for ambiguous in (first_round, second_round):
            self.assertEqual(ambiguous.review_status, 'Rejected')
            self.assertEqual(ambiguous.decision_reason, EXPIRED)
            self.assertEqual(deadline_policy.aware(ambiguous.reviewed_at), CUTOFF)
        self.assert_decision(competitor, 'Rejected', deadline_policy.ASSIGNED_ELSEWHERE_REASON)
        self.assertEqual(self.db.query(StudentFypRanking).filter_by(review_status='Approved').count(), 0)

    def test_selected_rank_disambiguates_legacy_same_title_rounds(self):
        other_round = self.rank(position=2, status='Rejected', reason=EXPIRED, reviewed=CUTOFF)
        winner = self.rank(number=2, position=1, status='Rejected', reason=EXPIRED, reviewed=CUTOFF)
        self.allocate(reference='Ranked title · Choice 1 allocated', selected_rank=1)

        self.reconcile()

        self.assert_decision(winner, 'Approved', deadline_policy.CONFIRMED_ALLOCATION_REASON)
        self.assertEqual(other_round.review_status, 'Rejected')
        self.assertEqual(self.db.query(StudentFypRanking).filter_by(review_status='Approved').count(), 1)

    def test_application_submitted_after_existing_assignment_is_not_approved(self):
        later_application = self.rank(status='Rejected', reason=EXPIRED, reviewed=CUTOFF)
        later_application.submitted_at = ALLOCATED_AT + timedelta(hours=1)
        self.allocate(reference='Ranked title · Choice 1 allocated')

        self.assertEqual(self.reconcile(), 0)
        self.assertEqual(later_application.review_status, 'Rejected')
        self.assertEqual(later_application.decision_reason, EXPIRED)
        self.assertEqual(deadline_policy.aware(later_application.reviewed_at), CUTOFF)

    def test_own_proposal_source_must_belong_to_allocated_student(self):
        unrelated_proposal = self.proposal(student=self.other_student, status='Submitted')
        self.allocate(proposal=unrelated_proposal)

        self.assertEqual(self.reconcile(), 0)
        self.assertEqual(unrelated_proposal.status, 'Submitted')
        self.assertIsNone(unrelated_proposal.decision_reason)

    def test_targeted_repair_does_not_change_other_students(self):
        winner = self.rank(status='Rejected', reason=EXPIRED, reviewed=CUTOFF)
        untouched = self.rank(student=self.other_student, status='Rejected', reason=EXPIRED, reviewed=CUTOFF)
        self.allocate()
        self.allocate(student=self.other_student)

        self.assertEqual(self.reconcile([self.student.id]), 1)

        self.assert_decision(winner, 'Approved', deadline_policy.CONFIRMED_ALLOCATION_REASON)
        self.assertEqual(untouched.review_status, 'Rejected')
        self.assertEqual(untouched.decision_reason, EXPIRED)
        self.assertEqual(deadline_policy.aware(untouched.reviewed_at), CUTOFF)

    def test_empty_target_list_does_not_repair_every_student(self):
        winner = self.rank(status='Rejected', reason=EXPIRED, reviewed=CUTOFF)
        self.allocate()

        self.assertEqual(self.reconcile([]), 0)
        self.assertEqual(winner.review_status, 'Rejected')
        self.assertEqual(winner.decision_reason, EXPIRED)

    def test_student_and_lecturer_ranking_responses_agree_on_confirmed_result(self):
        winner = self.rank(status='Rejected', reason=EXPIRED, reviewed=CUTOFF)
        self.allocate(reference='Ranked title · Choice 1 allocated')
        self.review_deadline()
        self.db.commit()

        student_response = self.client.get('/api/applications/student/rankings')
        self.assertEqual(student_response.status_code, 200, student_response.text)
        student_row = next(row for row in student_response.json() if row['id'] == winner.id)
        self.assertEqual(student_row['review_status'], 'Approved')
        self.assertEqual(student_row['decision_reason'], deadline_policy.CONFIRMED_ALLOCATION_REASON)
        self.assertEqual(student_row['review_policy']['status'], 'Completed')
        self.actor = self.lecturer
        with patch('app.routers.application.generate_allocation', return_value={'candidate_scores': []}):
            lecturer_response = self.client.get(f'/api/applications/lecturer/titles/{self.title.id}/applicants')
        self.assertEqual(lecturer_response.status_code, 200, lecturer_response.text)
        lecturer_row = next(row for row in lecturer_response.json() if row['student_id'] == self.student.id)
        self.assertEqual(lecturer_row['review_status'], 'Approved')
        self.assertTrue(lecturer_row['is_allocated'])
        self.assertFalse(lecturer_row['is_allocated_elsewhere'])
        self.assertEqual(lecturer_row['decision_reason'], student_row['decision_reason'])

    def test_student_and_lecturer_own_proposal_responses_agree_on_confirmed_result(self):
        winner = self.proposal(status='Rejected', reason=EXPIRED, response=EXPIRED, reviewed=CUTOFF)
        self.allocate(proposal=winner)
        self.review_deadline('lecturer_proposal_review')
        self.db.commit()

        student_response = self.client.get('/api/applications/student/own-proposals')
        self.assertEqual(student_response.status_code, 200, student_response.text)
        student_row = next(row for row in student_response.json() if row['id'] == winner.id)
        self.assertEqual(student_row['status'], 'Approved')
        self.assertFalse(student_row['can_review'])
        self.assertNotIn('review_policy', student_row)
        self.assertEqual(student_row['decision_reason'], deadline_policy.CONFIRMED_ALLOCATION_REASON)
        self.actor = self.lecturer
        snapshot = {'topics': [], 'screening_available': True, 'screening_error': None, 'threshold': 0.85}
        with patch('app.routers.application.screen_topics', return_value=snapshot):
            lecturer_response = self.client.get('/api/applications/lecturer/own-proposals')
        self.assertEqual(lecturer_response.status_code, 200, lecturer_response.text)
        lecturer_row = next(row for row in lecturer_response.json() if row['id'] == winner.id)
        self.assertEqual(lecturer_row['status'], 'Approved')
        self.assertEqual(lecturer_row['decision_reason'], student_row['decision_reason'])
        self.assertEqual(lecturer_row['lecturer_response'], deadline_policy.CONFIRMED_ALLOCATION_REASON)


if __name__ == '__main__':
    unittest.main()
