"""Coordinator reopening uses isolated databases and preserves final decisions."""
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
from app.models.deadline_event import AcademicPeriod, AcademicPeriodMembership, DeadlineApplicationReopening, DeadlineEvent, DeadlineScopeState
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.lecturer_profile import LecturerProfile
from app.models.panel_assignment import StudentProjectAllocation
from app.models.student_profile import StudentProfile
from app.models.user import User, UserRole
from app.routers import application, deadlines
from app.routers.auth import get_current_user
from app.services.deadline_policy import ASSIGNED_ELSEWHERE_REASON, EXPIRED_DECISION_REASON, finalize_expired_applications, policy_key, ranking_locked


NOW = datetime(2026, 10, 5, 4, tzinfo=timezone.utc)


class ExpiredApplicationReopeningTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite:///:memory:', connect_args={'check_same_thread': False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine, autoflush=False)()
        self.coordinator = self.user('Coordinator', UserRole.coordinator)
        self.lecturer = self.user('Lecturer', UserRole.lecturer)
        self.student = self.user('Applicant', UserRole.student)
        self.other = self.user('OtherApplicant', UserRole.student)
        self.db.add(LecturerProfile(user_id=self.lecturer.id, department='Software Engineering'))
        for student in (self.student, self.other):
            self.db.add(StudentProfile(user_id=student.id, full_name=student.first_name,
                matric_number=f'S{student.id}', programme='Software Engineering', cgpa=3.5, email=student.email,
                technical_skills='Python', tools_proficiency='Python', completed_courses='Databases',
                project_experience='No prior project, internship, or research experience'))
        self.title = FypTitle(lecturer_user_id=self.lecturer.id, title='A stable project', quota=8, status=FypTitleStatus.approved)
        self.second_title = FypTitle(lecturer_user_id=self.lecturer.id, title='Another project', quota=8, status=FypTitleStatus.approved)
        self.db.add_all([self.title, self.second_title, DeadlineScopeState(scope_id=0, revision=0)])
        self.db.commit()
        self.actor = self.coordinator
        app = FastAPI()
        app.include_router(deadlines.router, prefix='/api')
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
        row = User(first_name=name, last_name='Test', email=f'{name}@reopen.test', role=role, password_hash='test')
        self.db.add(row)
        self.db.flush()
        return row

    def review(self, activity='lecturer_ranking_review', number=1, scope=None, **times):
        row = DeadlineEvent(title=f'{activity} {number}', activity_id=activity, application_round=number,
            academic_period_id=scope, policy_key=policy_key(activity, scope or 0, number),
            opens_at=times.get('opens', NOW - timedelta(days=3)), closes_at=times.get('closes', NOW + timedelta(days=1)))
        self.db.add(row)
        self.db.commit()
        return row

    def rank(self, student=None, title=None, position=1, number=1, status='Rejected', reason=EXPIRED_DECISION_REASON):
        row = StudentFypRanking(student_id=(student or self.student).id, fyp_title_id=(title or self.title).id,
            rank_position=position, application_round=number, review_status=status,
            submitted_at=NOW - timedelta(days=4), reviewed_at=NOW - timedelta(hours=2) if status != 'Pending' else None,
            decision_reason=reason if status != 'Pending' else None)
        self.db.add(row)
        self.db.commit()
        return row

    def proposal(self, student=None, number=1, status='Rejected', reason=EXPIRED_DECISION_REASON, response=EXPIRED_DECISION_REASON):
        row = StudentOwnProposal(student_id=(student or self.student).id, lecturer_user_id=self.lecturer.id,
            application_round=number, title='Student project', description='Existing content', expected_outcome='A prototype',
            status=status, decision_reason=reason, lecturer_response=response,
            submitted_at=NOW - timedelta(days=4), reviewed_at=NOW - timedelta(hours=2))
        self.db.add(row)
        self.db.commit()
        return row

    def reopen(self, event):
        return self.client.post(f'/api/deadlines/coordinator/{event.id}/reopen-expired-applications')

    def metadata(self, event):
        response = self.client.get('/api/deadlines/coordinator')
        self.assertEqual(response.status_code, 200, response.text)
        return next(row for row in response.json() if row['id'] == event.id)

    def assert_result(self, response, reopened, skipped=0):
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()['reopened_count'], reopened)
        self.assertEqual(response.json()['skipped_count'], skipped)

    def test_expire_extend_explicitly_reopen_and_lecturer_can_approve(self):
        item = self.rank(status='Pending')
        competitor = self.rank(title=self.second_title, position=2, status='Pending')
        submitted = item.submitted_at
        self.review('student_ranking', opens=NOW - timedelta(days=5), closes=NOW - timedelta(days=3))
        event = self.review(closes=NOW - timedelta(hours=1))
        finalize_expired_applications(self.db, NOW)
        self.db.commit()
        self.assertEqual(item.review_status, 'Rejected')
        payload = {'title': event.title, 'activity_id': event.activity_id, 'application_round': 1,
                   'opens_at': (NOW - timedelta(days=3)).isoformat(), 'closes_at': (NOW + timedelta(days=1)).isoformat()}
        extended = self.client.put(f'/api/deadlines/coordinator/{event.id}', json=payload)
        self.assertEqual(extended.status_code, 200, extended.text)
        self.assertEqual(extended.json()['reopenable_applications_count'], 2)
        self.db.refresh(item)
        self.assertEqual(item.review_status, 'Rejected', 'Extending alone must preserve the published outcome.')
        self.assert_result(self.reopen(event), 2)
        self.db.refresh(item)
        self.assertEqual(item.review_status, 'Pending')
        self.assertEqual(item.submitted_at, submitted)
        self.assertIsNone(item.reviewed_at)
        self.assertIsNone(item.decision_reason)
        self.actor = self.lecturer
        with patch('app.routers.application.generate_allocation', return_value={'candidate_scores': []}):
            applicants = self.client.get(f'/api/applications/lecturer/titles/{self.title.id}/applicants').json()
        applicant = next(row for row in applicants if row['student_id'] == self.student.id)
        self.assertEqual(applicant['review_status'], 'Pending')
        self.assertTrue(applicant['review_policy']['can_submit'])
        with patch('app.services.panel_allocation_engine.assert_allocation_allowed'):
            approved = self.client.post(f'/api/applications/lecturer/titles/{self.title.id}/allocations/{self.student.id}?application_round=1')
        self.assertEqual(approved.status_code, 201, approved.text)
        self.db.refresh(item)
        self.db.refresh(competitor)
        self.assertEqual(item.review_status, 'Approved')
        self.assertEqual(competitor.review_status, 'Rejected')
        self.assertNotEqual(competitor.decision_reason, EXPIRED_DECISION_REASON)
        self.assertEqual(self.db.query(StudentProjectAllocation).count(), 1)
        self.actor = self.coordinator
        self.assert_result(self.reopen(event), 0)

    def test_manual_rejection_and_approval_preserved_and_shared_lock_untouched(self):
        event = self.review()
        automatic = self.rank()
        manual = self.rank(title=self.second_title, position=2, reason='Rejected by supervising lecturer.')
        approved = self.rank(student=self.other, status='Approved', reason='Approved by supervising lecturer.')
        old_manual = (manual.review_status, manual.reviewed_at, manual.decision_reason)
        old_approved = (approved.review_status, approved.reviewed_at, approved.decision_reason)
        self.db.get(DeadlineScopeState, 0).ranking_locked_at = NOW - timedelta(hours=2)
        self.db.commit()
        self.assert_result(self.reopen(event), 1)
        self.db.refresh(manual)
        self.db.refresh(approved)
        self.assertEqual((manual.review_status, manual.reviewed_at, manual.decision_reason), old_manual)
        self.assertEqual((approved.review_status, approved.reviewed_at, approved.decision_reason), old_approved)
        self.assertEqual(automatic.review_status, 'Pending')
        self.assertTrue(ranking_locked(self.db, 0, 1))
        self.assertIsNotNone(self.db.get(DeadlineScopeState, 0).ranking_locked_at)

    def test_old_and_current_deadline_messages_are_both_reopenable(self):
        event = self.review()
        old = self.rank(reason='Decision deadline passed without a lecturer decision.')
        current = self.rank(title=self.second_title, position=2)
        self.assertEqual(self.metadata(event)['reopenable_applications_count'], 2)
        self.assert_result(self.reopen(event), 2)
        for item in (old, current):
            self.db.refresh(item)
            self.assertEqual(item.review_status, 'Pending')
            self.assertIsNone(item.decision_reason)

    def test_requires_coordinator_existing_review_event_and_open_saved_window(self):
        event = self.review()
        item = self.rank()
        for actor in (self.student, self.lecturer):
            self.actor = actor
            self.assertEqual(self.reopen(event).status_code, 403)
        self.actor = self.coordinator
        self.assertEqual(self.client.post('/api/deadlines/coordinator/999/reopen-expired-applications').status_code, 404)
        other_event = self.review(activity='student_ranking')
        self.assertEqual(self.reopen(other_event).status_code, 409)
        for opens, closes in ((NOW - timedelta(days=1), NOW), (NOW + timedelta(hours=1), NOW + timedelta(days=1))):
            event.opens_at, event.closes_at = opens, closes
            self.db.commit()
            self.assertFalse(self.metadata(event)['can_reopen_expired_applications'])
            self.assertEqual(self.reopen(event).status_code, 409)
            self.db.refresh(item)
            self.assertEqual(item.review_status, 'Rejected')

    def test_exact_opening_boundary_allows_reopening(self):
        event = self.review(opens=NOW)
        self.rank()
        self.assertTrue(self.metadata(event)['can_reopen_expired_applications'])
        self.assert_result(self.reopen(event), 1)

    def test_assigned_student_result_is_reconciled_and_allocation_survives(self):
        event = self.review()
        item = self.rank()
        allocation = StudentProjectAllocation(student_user_id=self.student.id, supervisor_user_id=self.lecturer.id,
            source_type='ranked_title', fyp_title_id=self.second_title.id, project_title=self.second_title.title, is_active=True)
        self.db.add(allocation)
        self.db.commit()
        info = self.metadata(event)
        self.assertEqual(info['expired_applications_count'], 0)
        self.assertEqual(info['reopenable_applications_count'], 0)
        self.assertFalse(info['can_reopen_expired_applications'])
        self.assert_result(self.reopen(event), 0)
        self.assertEqual(item.review_status, 'Rejected')
        self.assertEqual(item.decision_reason, ASSIGNED_ELSEWHERE_REASON)
        self.assertTrue(allocation.is_active)

    def test_default_and_scoped_policies_reopen_only_effective_matching_rows(self):
        period = AcademicPeriod(semester='2026/27', cohort='Scoped', period_key='2026/27|Scoped')
        self.db.add(period)
        self.db.flush()
        self.db.add(AcademicPeriodMembership(user_id=self.other.id, academic_period_id=period.id))
        self.db.commit()
        default = self.review()
        scoped = self.review(scope=period.id)
        first, second = self.rank(), self.rank(student=self.other)
        self.assertEqual(self.metadata(default)['expired_applications_count'], 1)
        self.assert_result(self.reopen(default), 1)
        self.assertEqual(first.review_status, 'Pending')
        self.assertEqual(second.review_status, 'Rejected')
        self.assert_result(self.reopen(scoped), 1)
        self.assertEqual(second.review_status, 'Pending')

    def test_later_saved_round_prevents_restoring_round_one_history(self):
        event = self.review()
        first = self.rank()
        second = self.rank(number=2, reason='Rejected by supervising lecturer.')
        self.assert_result(self.reopen(event), 0, 1)
        self.assertEqual(first.review_status, 'Rejected')
        self.assertEqual(second.review_status, 'Rejected')

    def test_current_round_from_schedule_also_prevents_round_one_reopening(self):
        event = self.review()
        first = self.rank()
        self.review(activity='student_ranking', number=2, opens=NOW - timedelta(hours=1))
        self.assertEqual(self.metadata(event)['reopenable_applications_count'], 0)
        self.assertEqual(self.reopen(event).status_code, 409, 'The invalid overlapping saved schedule must be corrected first.')
        self.assertEqual(first.review_status, 'Rejected')

    def test_round_two_reopens_without_changing_round_one(self):
        event = self.review(number=2)
        first, second = self.rank(), self.rank(number=2)
        self.assert_result(self.reopen(event), 1)
        self.assertEqual(first.review_status, 'Rejected')
        self.assertEqual(second.review_status, 'Pending')

    def test_active_other_pathway_blocks_ranking_reopen(self):
        event = self.review()
        item = self.rank()
        self.proposal(status='Revision Requested', reason=None, response='Please revise the scope.')
        self.assert_result(self.reopen(event), 0, 1)
        self.assertEqual(item.review_status, 'Rejected')

    def test_retired_own_proposal_review_cannot_reopen_or_change_decisions(self):
        event = self.review(activity='lecturer_proposal_review')
        generated = self.proposal(number=1)
        manual = self.proposal(student=self.other, number=2,
            reason='Rejected by supervising lecturer.', response='Outside my research area.')
        self.assertEqual(self.reopen(event).status_code, 409)
        self.db.refresh(generated)
        self.db.refresh(manual)
        self.assertEqual(generated.status, 'Rejected')
        self.assertEqual(generated.description, 'Existing content')
        self.assertEqual(manual.status, 'Rejected')
        self.assertEqual(manual.lecturer_response, 'Outside my research area.')
        self.assertEqual(self.db.query(DeadlineApplicationReopening).count(), 0)

    def test_reopen_is_idempotent_and_applications_can_expire_again(self):
        event = self.review()
        item = self.rank()
        self.assert_result(self.reopen(event), 1)
        audit = self.db.query(DeadlineApplicationReopening).one()
        self.assertEqual(audit.deadline_event_id, event.id)
        self.assertEqual(audit.application_id, item.id)
        self.assertEqual(audit.student_user_id, self.student.id)
        self.assertEqual(audit.reopened_by_user_id, self.coordinator.id)
        self.assertEqual(audit.previous_decision_reason, EXPIRED_DECISION_REASON)
        self.assertEqual(audit.previous_reviewed_at, (NOW - timedelta(hours=2)).replace(tzinfo=None))
        self.assertEqual(audit.new_closes_at, (NOW + timedelta(days=1)).replace(tzinfo=None))
        self.assert_result(self.reopen(event), 0)
        self.assertEqual(self.db.query(DeadlineApplicationReopening).count(), 1)
        self.assertEqual(finalize_expired_applications(self.db, NOW + timedelta(days=1)), 1)
        self.db.commit()
        self.db.refresh(item)
        self.assertEqual(item.review_status, 'Rejected')
        self.assertEqual(item.decision_reason, EXPIRED_DECISION_REASON)

    def test_audit_remains_when_deadline_is_deleted_and_new_cycle_is_recorded(self):
        event = self.review()
        item = self.rank()
        self.assert_result(self.reopen(event), 1)
        cutoff = NOW + timedelta(days=1)
        finalize_expired_applications(self.db, cutoff)
        self.db.commit()
        event.closes_at = NOW + timedelta(days=3)
        self.db.commit()
        with patch('app.services.deadline_policy.utc_now', return_value=cutoff):
            self.assert_result(self.reopen(event), 1)
        self.assertEqual(self.db.query(DeadlineApplicationReopening).count(), 2)
        audits = self.db.query(DeadlineApplicationReopening).order_by(DeadlineApplicationReopening.id).all()
        self.assertEqual(audits[1].previous_reviewed_at, cutoff.replace(tzinfo=None))
        event_id, event_title = event.id, event.title
        deleted = self.client.delete(f'/api/deadlines/coordinator/{event_id}')
        self.assertEqual(deleted.status_code, 204, deleted.text)
        self.assertIsNone(self.db.get(DeadlineEvent, event_id))
        self.assertEqual(self.db.query(DeadlineApplicationReopening).count(), 2)
        self.assertEqual(audits[0].deadline_title, event_title)
        self.assertEqual(item.review_status, 'Pending')

    def test_student_deadline_response_does_not_expose_coordinator_counts(self):
        event = self.review()
        self.rank()
        self.assertEqual(self.metadata(event)['expired_applications_count'], 1)
        self.actor = self.student
        response = self.client.get('/api/deadlines/student')
        self.assertEqual(response.status_code, 200, response.text)
        info = next(row for row in response.json() if row['id'] == event.id)
        self.assertEqual(info['expired_applications_count'], 0)
        self.assertEqual(info['reopenable_applications_count'], 0)
        self.assertFalse(info['can_reopen_expired_applications'])



if __name__ == '__main__':
    unittest.main()
