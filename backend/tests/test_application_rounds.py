"""Application APIs retain history while enforcing per-round eligibility and decisions."""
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
from app.models.deadline_event import AcademicPeriod, AcademicPeriodMembership, DeadlineEvent
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.lecturer_profile import LecturerProfile
from app.models.panel_assignment import StudentProjectAllocation
from app.models.student_profile import StudentProfile
from app.models.user import User, UserRole
from app.routers import application, deadlines, fyp_titles
from app.routers.auth import get_current_user
from app.services.allocation_engine import fetch_allocation_data
from app.services.deadline_policy import policy_key


NOW = datetime(2026, 10, 5, 4, tzinfo=timezone.utc)


class ApplicationRoundAPITest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite:///:memory:', connect_args={'check_same_thread': False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine, autoflush=False)()
        self.lecturer = self.user('Lecturer', UserRole.lecturer)
        self.other_lecturer = self.user('OtherLecturer', UserRole.lecturer)
        self.student = self.user('Student', UserRole.student)
        self.other_student = self.user('OtherStudent', UserRole.student)
        for lecturer in (self.lecturer, self.other_lecturer):
            self.db.add(LecturerProfile(user_id=lecturer.id, department='Software Engineering'))
        for student in (self.student, self.other_student):
            self.db.add(StudentProfile(user_id=student.id, full_name=student.first_name,
                matric_number=f'S{student.id}', programme='Software Engineering', cgpa=3.5, email=student.email,
                technical_skills='Python', tools_proficiency='Python', completed_courses='Databases',
                project_experience='No prior project, internship, or research experience'))
        self.titles = []
        for index in range(5):
            title = FypTitle(lecturer_user_id=self.lecturer.id, title=f'Title {index}', quota=2, status=FypTitleStatus.approved)
            self.db.add(title)
            self.db.flush()
            self.titles.append(title)
        self.db.commit()
        self.actor = self.student
        app = FastAPI()
        app.include_router(application.router, prefix='/api')
        app.include_router(deadlines.router, prefix='/api')
        app.include_router(fyp_titles.router, prefix='/api')
        app.dependency_overrides[get_db] = lambda: self.db
        app.dependency_overrides[get_current_user] = lambda: self.actor
        self.client = TestClient(app)
        for target in ('app.services.panel_allocation_engine.assert_allocation_allowed', 'app.routers.application.assert_review_current'):
            mock = patch(target)
            mock.start()
            self.addCleanup(mock.stop)
        clock = patch('app.services.deadline_policy.utc_now', return_value=NOW)
        self.clock = clock.start()
        self.addCleanup(clock.stop)

    def tearDown(self):
        self.client.close()
        self.db.close()
        self.engine.dispose()

    def user(self, name, role):
        row = User(first_name=name, last_name='Test', email=f'{name}@rounds.test', role=role, password_hash='test')
        self.db.add(row)
        self.db.flush()
        return row

    def deadline(self, activity, number, *, closes=NOW + timedelta(days=2), opens=NOW - timedelta(days=1), scope=0):
        row = DeadlineEvent(title=activity, activity_id=activity, application_round=number,
            academic_period_id=scope or None, policy_key=policy_key(activity, scope, number),
            opens_at=opens, closes_at=closes)
        self.db.add(row)
        self.db.commit()
        return row

    def open_round_two(self):
        self.deadline('lecturer_ranking_review', 1, closes=NOW - timedelta(hours=1), opens=NOW - timedelta(days=2))
        self.deadline('lecturer_ranking_review', 2)
        self.deadline('student_ranking', 2)
        self.deadline('student_own_title_submission', 1)
        self.deadline('lecturer_proposal_review', 1)

    def rank(self, number=1, status='Pending', student=None, title=None):
        row = StudentFypRanking(student_id=(student or self.student).id, fyp_title_id=(title or self.titles[0]).id,
            rank_position=1, application_round=number, review_status=status)
        self.db.add(row)
        self.db.commit()
        return row

    def proposal(self, number=1, status='Submitted', lecturer=None):
        row = StudentOwnProposal(student_id=self.student.id, lecturer_user_id=(lecturer or self.lecturer).id,
            title=f'Own round {number}', application_round=number, status=status)
        self.db.add(row)
        self.db.commit()
        return row

    def submit_ranking(self, number=2, title=None):
        return self.client.post('/api/applications/student/rankings', json={
            'application_round': number, 'ranked_title_ids': [(title or self.titles[0]).id]})

    def test_saved_standard_messages_display_current_copy_without_rewriting_history(self):
        ranking = self.rank(status='Rejected')
        proposal = self.proposal(status='Rejected')
        messages = (
            ('Awaiting lecturer decision.', 'Awaiting decision.'),
            ('Approved by supervising lecturer.', 'Approved by supervisor.'),
            ('Rejected by supervising lecturer.', 'Rejected by supervisor.'),
            ('Assignment removed by supervising lecturer.', 'Approval removed by supervisor.'),
            ('Decision deadline passed without a lecturer decision.', 'No decision submitted by supervisor before deadline.'),
            ('Another application was approved and a FYP title has been assigned.', 'Another title has been assigned.'),
            ('Approved through the existing confirmed FYP project allocation.', 'Assignment confirmed.'),
            ('Withdrawn by student. The proposal can be revised and resubmitted while submissions are open.',
             'Proposal withdrawn.'),
            ('Proposal withdrawn. Resubmit while applications are open.', 'Proposal withdrawn.'),
            ('Title and supervisor confirmed.', 'Title and supervisor confirmed.'),
            ('Application rejected by lecturer.', 'Application rejected by supervisor.'),
            ('Please revise the project scope.', 'Please revise the project scope.'),
            (None, None),
        )
        for saved, displayed in messages:
            with self.subTest(saved=saved):
                ranking.decision_reason = proposal.decision_reason = saved
                self.db.commit()
                ranked_response = self.client.get('/api/applications/student/rankings?application_round=1')
                own_response = self.client.get('/api/applications/student/own-proposals')
                self.assertEqual(ranked_response.status_code, 200, ranked_response.text)
                self.assertEqual(own_response.status_code, 200, own_response.text)
                self.assertEqual(ranked_response.json()[0]['decision_reason'], displayed)
                self.assertEqual(own_response.json()[0]['decision_reason'], displayed)
                self.db.refresh(ranking)
                self.db.refresh(proposal)
                self.assertEqual(ranking.decision_reason, saved)
                self.assertEqual(proposal.decision_reason, saved)

    def submit_proposal(self, number=1):
        return self.client.post('/api/applications/student/own-proposals', json={
            'application_round': number, 'lecturer_user_id': self.lecturer.id, 'title': f'New own round {number}',
            'collaborator': 'Faculty office', 'tools': 'Python',
            'description': 'A project planning tool.', 'outcome': 'A tested prototype.',
        })

    def test_cutoff_publishes_rejections_before_second_round_and_allows_pathway_switch(self):
        old = self.rank()
        self.open_round_two()
        state = self.client.get('/api/applications/student/application-state').json()
        self.assertEqual(state['application_round'], 2)
        self.assertTrue(state['can_apply'])
        self.assertIsNone(state['selected_pathway'])
        result = state['rounds'][0]['rankings'][0]
        self.assertEqual(result['review_status'], 'Rejected')
        self.assertIn('deadline', result['decision_reason'].lower())
        self.assertFalse(result['review_policy']['can_submit'])
        response = self.submit_proposal()
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()['application_round'], 1)
        self.assertEqual(self.db.get(StudentFypRanking, old.id).review_status, 'Rejected')
        self.assertEqual(self.submit_ranking().status_code, 409)
        self.assertEqual(self.client.get('/api/applications/student/rankings').json(), [])
        self.assertEqual(len(self.client.get('/api/applications/student/rankings?application_round=1').json()), 1)

    def test_rejected_own_proposal_history_survives_ranking_withdrawal_and_resubmission(self):
        old = self.proposal(status='Rejected')
        self.open_round_two()
        self.assertEqual(self.submit_ranking().status_code, 200)
        self.assertEqual(self.submit_ranking(title=self.titles[1]).status_code, 409)
        self.assertEqual(self.db.get(StudentOwnProposal, old.id).title, 'Own round 1')
        self.assertEqual(self.client.delete('/api/applications/student/rankings?application_round=1').status_code, 409)
        withdrawn = self.client.delete('/api/applications/student/rankings?application_round=2')
        self.assertEqual(withdrawn.status_code, 200, withdrawn.text)
        self.assertEqual([row['fyp_title_id'] for row in withdrawn.json()['rankings']], [self.titles[0].id])
        self.assertEqual(self.submit_ranking(title=self.titles[1]).status_code, 200)
        self.assertIsNotNone(self.db.get(StudentOwnProposal, old.id))

    def test_own_title_resubmission_uses_single_application_and_keeps_ranking_history(self):
        old = self.proposal(status='Rejected')
        self.open_round_two()
        response = self.submit_proposal()
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()['id'], old.id)
        self.assertEqual(response.json()['application_round'], 1)
        self.assertEqual(self.db.get(StudentOwnProposal, old.id).status, 'Submitted')
        self.assertEqual(len(self.client.get('/api/applications/student/own-proposals').json()), 1)
        self.assertEqual(len(self.client.get('/api/applications/student/own-proposals?application_round=1').json()), 1)

    def test_successful_round_one_student_cannot_apply_through_either_pathway(self):
        self.proposal(status='Approved')
        self.open_round_two()
        for number in (1, 2):
            self.assertEqual(self.submit_ranking(number).status_code, 409)
            self.assertEqual(self.submit_proposal(number).status_code, 409)
        state = self.client.get('/api/applications/student/application-state').json()
        self.assertTrue(state['has_title'])
        self.assertFalse(state['can_apply'])
        self.assertEqual(state['application_round'], 1)

    def test_confirmed_title_summary_uses_allocation_without_application_history(self):
        self.db.add(StudentProjectAllocation(student_user_id=self.student.id,
            supervisor_user_id=self.lecturer.id, source_type='ranked_title', fyp_title_id=self.titles[0].id,
            project_title=self.titles[0].title, is_active=True))
        self.db.commit()
        response = self.client.get('/api/applications/student/application-state')
        self.assertEqual(response.status_code, 200, response.text)
        state = response.json()
        self.assertTrue(state['has_title'])
        self.assertEqual(state['confirmed_project'], {
            'title': self.titles[0].title, 'supervisor_name': 'Lecturer Test',
            'fyp_title_id': self.titles[0].id, 'own_proposal_id': None,
        })
        self.assertTrue(all(not row['rankings'] for row in state['rounds']))
        self.actor = self.other_student
        self.assertIsNone(self.client.get('/api/applications/student/application-state').json()['confirmed_project'])

    def test_confirmed_proposal_summary_uses_its_source_and_supervisor(self):
        proposal = self.proposal(status='Approved', lecturer=self.other_lecturer)
        self.db.add(StudentProjectAllocation(student_user_id=self.student.id,
            supervisor_user_id=self.other_lecturer.id, source_type='own_proposal', own_proposal_id=proposal.id,
            project_title=proposal.title, is_active=True))
        self.db.commit()
        response = self.client.get('/api/applications/student/application-state')
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()['confirmed_project'], {
            'title': proposal.title, 'supervisor_name': 'OtherLecturer Test',
            'fyp_title_id': None, 'own_proposal_id': proposal.id,
        })

    def test_student_title_details_allow_assigned_title_without_exposing_other_drafts(self):
        self.titles[0].status = FypTitleStatus.draft
        self.titles[0].description = 'Assigned project scope'
        self.titles[1].status = FypTitleStatus.draft
        self.db.add(StudentProjectAllocation(student_user_id=self.student.id,
            supervisor_user_id=self.lecturer.id, source_type='ranked_title', fyp_title_id=self.titles[0].id,
            project_title=self.titles[0].title, is_active=True))
        self.db.commit()
        details_path = f'/api/fyp-titles/student/titles/{self.titles[0].id}'
        response = self.client.get(details_path)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()['description'], 'Assigned project scope')
        self.assertEqual(response.json()['lecturer_name'], 'Lecturer Test')
        self.assertEqual(response.json()['student_names'], ['Student'])
        self.assertEqual(response.json()['allocated_count'], 1)
        self.assertEqual(self.client.get(f'/api/fyp-titles/student/titles/{self.titles[1].id}').status_code, 404)
        self.actor = self.other_student
        self.assertEqual(self.client.get(details_path).status_code, 404)
        self.assertEqual(self.client.get(f'/api/fyp-titles/student/titles/{self.titles[2].id}').status_code, 200)
        self.actor = self.lecturer
        self.assertEqual(self.client.get(details_path).status_code, 403)

    def test_second_round_requires_only_first_round_pathway_one_cutoff(self):
        self.deadline('student_ranking', 2)
        self.assertEqual(self.submit_ranking().status_code, 409)
        self.deadline('lecturer_proposal_review', 1, closes=NOW + timedelta(hours=1))
        self.assertEqual(self.submit_ranking().status_code, 409)
        self.deadline('lecturer_ranking_review', 1, closes=NOW - timedelta(hours=1))
        self.assertEqual(self.submit_ranking().status_code, 200)

    def test_coordinator_schedules_round_three_ranking_and_review_in_order(self):
        round_two_cutoff = NOW + timedelta(days=1)
        round_three_cutoff = round_two_cutoff + timedelta(days=1)
        self.deadline('lecturer_ranking_review', 2, closes=round_two_cutoff)
        self.actor = self.user('Coordinator', UserRole.coordinator)

        def create_deadline(activity, opens, closes):
            return self.client.post('/api/deadlines/coordinator', json={
                'title': activity, 'activity_id': activity, 'application_round': 3,
                'opens_at': opens.isoformat(), 'closes_at': closes.isoformat(),
            })

        early_ranking = create_deadline('student_ranking', NOW, round_three_cutoff)
        self.assertEqual(early_ranking.status_code, 409, early_ranking.text)
        self.assertIn('Round 2', early_ranking.json()['detail'])
        ranking = create_deadline('student_ranking', round_two_cutoff, round_three_cutoff)
        self.assertEqual(ranking.status_code, 201, ranking.text)
        early_review = create_deadline('lecturer_ranking_review', round_two_cutoff, round_three_cutoff)
        self.assertEqual(early_review.status_code, 409, early_review.text)
        review = create_deadline('lecturer_ranking_review', round_three_cutoff, round_three_cutoff + timedelta(days=1))
        self.assertEqual(review.status_code, 201, review.text)
        self.assertEqual(ranking.json()['application_round'], 3)
        self.assertEqual(review.json()['application_round'], 3)
        self.assertEqual(create_deadline('student_own_title_submission', round_two_cutoff, round_three_cutoff).status_code, 422)

    def test_round_three_submits_reviews_and_removes_allocation_with_history(self):
        first = self.rank(status='Rejected')
        second = self.rank(number=2)
        self.rank(number=2, status='Approved', student=self.other_student, title=self.titles[1])
        review_start = NOW + timedelta(hours=1)
        self.deadline('lecturer_ranking_review', 2, closes=NOW)
        self.deadline('student_ranking', 3, opens=NOW, closes=review_start)
        self.deadline('lecturer_ranking_review', 3, opens=review_start)

        self.clock.return_value = NOW - timedelta(microseconds=1)
        self.assertEqual(self.submit_ranking(3).status_code, 409)
        self.clock.return_value = NOW
        self.assertEqual(self.submit_ranking(2).status_code, 409)
        self.actor = self.other_student
        self.assertEqual(self.submit_ranking(3).status_code, 409)
        self.actor = self.student
        submission = self.submit_ranking(3)
        self.assertEqual(submission.status_code, 200, submission.text)
        self.assertEqual(submission.json()['rankings'][0]['application_round'], 3)
        state = self.client.get('/api/applications/student/application-state').json()
        self.assertEqual(state['application_round'], 3)
        self.assertEqual([row['application_round'] for row in state['rounds']], [1, 2, 3])
        self.assertEqual([row['rankings'][0]['review_status'] for row in state['rounds']], ['Rejected', 'Rejected', 'Pending'])

        self.actor = self.lecturer
        decision = f'/api/applications/lecturer/titles/{self.titles[0].id}/allocations/{self.student.id}'
        self.assertEqual(self.client.post(decision, params={'application_round': 3}).status_code, 409)
        self.clock.return_value = review_start
        approval = self.client.post(decision, params={'application_round': 3})
        self.assertEqual(approval.status_code, 201, approval.text)
        removal = self.client.delete(decision, params={'application_round': 3, 'allocation_id': approval.json()['id']})
        self.assertEqual(removal.status_code, 200, removal.text)
        self.assertEqual(removal.json()['application_round'], 3)
        self.assertEqual(self.db.get(StudentFypRanking, first.id).review_status, 'Rejected')
        self.assertEqual(self.db.get(StudentFypRanking, second.id).review_status, 'Rejected')

    def test_stale_first_round_submission_and_full_title_are_rejected(self):
        self.open_round_two()
        self.assertEqual(self.submit_ranking(1).status_code, 409)
        self.assertEqual(self.submit_proposal(2).status_code, 409)

    def test_unsuccessful_ranking_can_switch_to_own_title_before_ranking_round_two_opens(self):
        old = self.rank(status='Rejected')
        self.deadline('student_ranking', 1, closes=NOW - timedelta(hours=1))
        self.deadline('student_own_title_submission', 1)
        response = self.submit_proposal()
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()['application_round'], 1)
        self.assertEqual(self.db.get(StudentFypRanking, old.id).review_status, 'Rejected')
        self.assertEqual(self.client.get('/api/applications/student/application-state').json()['selected_pathway'], 'pathway2')

    def test_single_own_title_deadline_still_blocks_when_closed(self):
        self.rank(status='Rejected')
        self.open_round_two()
        own = self.db.query(DeadlineEvent).filter_by(activity_id='student_own_title_submission').one()
        own.closes_at = NOW
        self.db.commit()
        state = self.client.get('/api/applications/student/application-state').json()
        self.assertTrue(state['ranking_policy']['can_submit'])
        self.assertFalse(state['proposal_policy']['can_submit'])
        self.assertEqual(self.submit_proposal().status_code, 409)

    def test_legacy_own_proposals_are_returned_regardless_of_ranking_round(self):
        old = self.proposal(number=2, status='Rejected')
        response = self.client.get('/api/applications/student/own-proposals').json()
        self.assertEqual([row['id'] for row in response], [old.id])
        state = self.client.get('/api/applications/student/application-state').json()
        self.assertEqual(state['application_round'], 1)
        self.assertEqual([row['id'] for row in state['own_proposals']], [old.id])

    def test_stale_first_round_full_title_is_rejected(self):
        self.open_round_two()
        self.titles[0].quota = 1
        self.db.add(StudentProjectAllocation(student_user_id=self.other_student.id,
            supervisor_user_id=self.lecturer.id, source_type='ranked_title', fyp_title_id=self.titles[0].id,
            project_title=self.titles[0].title, is_active=True))
        self.db.commit()
        self.assertEqual(self.submit_ranking().status_code, 409)
        self.assertEqual(self.submit_ranking(title=self.titles[1]).status_code, 200)

    def test_round_two_approval_uses_new_ranking_closes_other_choices_and_preserves_old_rejection(self):
        old = self.rank(status='Rejected')
        self.open_round_two()
        response = self.client.post('/api/applications/student/rankings', json={
            'application_round': 2, 'ranked_title_ids': [t.id for t in self.titles]})
        self.assertEqual(response.status_code, 200, response.text)
        self.actor = self.lecturer
        decision = f'/api/applications/lecturer/titles/{self.titles[0].id}/allocations/{self.student.id}'
        self.assertEqual(self.client.post(decision + '?application_round=1').status_code, 409)
        early = self.client.post(decision + '?application_round=2')
        self.assertEqual(early.status_code, 409)
        self.assertIn('Decisions start after Round 2 student ranking closes.', early.json()['detail'])
        self.db.query(DeadlineEvent).filter_by(activity_id='student_ranking', application_round=2).one().closes_at = NOW
        self.db.commit()
        response = self.client.post(decision + '?application_round=2')
        self.assertEqual(response.status_code, 201, response.text)
        self.assertEqual(self.db.get(StudentFypRanking, old.id).review_status, 'Rejected')
        current = self.db.query(StudentFypRanking).filter_by(student_id=self.student.id, application_round=2).all()
        self.assertEqual([r.review_status for r in current].count('Approved'), 1)
        self.assertEqual([r.review_status for r in current].count('Rejected'), 4)
        self.assertEqual(self.db.query(StudentProjectAllocation).count(), 1)
        self.assertEqual(self.client.post(decision + '?application_round=2').status_code, 409)
        self.actor = self.student
        self.assertEqual(self.submit_proposal().status_code, 409)

    def test_own_proposal_approval_closes_pending_alternatives_and_cannot_be_reversed(self):
        first = self.proposal()
        second = self.proposal(lecturer=self.other_lecturer)
        self.actor = self.lecturer
        response = self.client.patch(f'/api/applications/lecturer/own-proposals/{first.id}', json={'status': 'Approved'})
        self.assertEqual(response.status_code, 200, response.text)
        self.db.refresh(second)
        self.assertEqual(second.status, 'Rejected')
        self.assertIn('assigned', second.decision_reason)
        self.assertEqual(self.client.patch(f'/api/applications/lecturer/own-proposals/{first.id}', json={'status': 'Rejected'}).status_code, 409)
        self.actor = self.other_lecturer
        self.assertEqual(self.client.patch(f'/api/applications/lecturer/own-proposals/{second.id}', json={'status': 'Approved'}).status_code, 409)

    def test_student_scope_review_deadline_is_used_and_late_decision_does_not_override_expiry(self):
        row = self.rank()
        cohort = AcademicPeriod(semester='Semester 1', cohort='A', period_key='S1:A')
        self.db.add(cohort)
        self.db.flush()
        self.db.add(AcademicPeriodMembership(user_id=self.student.id, academic_period_id=cohort.id))
        self.db.commit()
        self.deadline('lecturer_ranking_review', 1)
        self.deadline('lecturer_ranking_review', 1, closes=NOW - timedelta(minutes=1), scope=cohort.id)
        self.actor = self.lecturer
        with patch('app.routers.application.generate_allocation', return_value={'candidate_scores': []}):
            records = self.client.get(f'/api/applications/lecturer/titles/{self.titles[0].id}/applicants').json()
        self.assertEqual(records[0]['review_status'], 'Rejected')
        self.assertEqual(records[0]['review_policy']['academic_period_id'], cohort.id)
        self.assertEqual(self.client.post(f'/api/applications/lecturer/titles/{self.titles[0].id}/allocations/{self.student.id}?application_round=1').status_code, 409)
        self.db.refresh(row)
        self.assertEqual(row.review_status, 'Rejected')

    def save_draft(self, *title_ids, number=1):
        return self.client.put('/api/applications/student/ranking-draft', json={'title_ids': title_ids, 'application_round': number})

    def draft_ids(self, number=1):
        response = self.client.get(f'/api/applications/student/ranking-draft?application_round={number}')
        self.assertEqual(response.status_code, 200, response.text)
        choices = response.json()['choices']
        return choices and [choice and choice['id'] for choice in choices]

    def test_ranking_draft_belongs_to_one_student_and_round_and_is_never_scored(self):
        first, second = self.titles[0].id, self.titles[1].id
        self.assertIsNone(self.draft_ids())
        self.assertEqual(self.save_draft(first, None, second, None, None).status_code, 200)
        self.assertEqual(self.draft_ids(), [first, None, second, None, None])
        self.assertEqual(self.save_draft(second).status_code, 200)
        self.assertEqual(self.draft_ids(), [second, None, None, None, None])
        self.assertIsNone(self.draft_ids(number=2))
        self.assertEqual(self.db.query(StudentFypRanking).count(), 0)
        self.assertEqual(fetch_allocation_data(self.db), [])
        self.actor = self.other_student
        self.assertIsNone(self.draft_ids())
        self.actor = self.lecturer
        self.assertEqual(self.save_draft(first).status_code, 403)

    def test_ranking_draft_is_cleared_by_submission_and_restored_by_withdrawal(self):
        ids = [self.titles[2].id, self.titles[0].id]
        self.assertEqual(self.save_draft(*ids).status_code, 200)
        submitted = self.client.post('/api/applications/student/rankings', json={'application_round': 1, 'ranked_title_ids': ids})
        self.assertEqual(submitted.status_code, 200, submitted.text)
        self.assertIsNone(self.draft_ids())
        self.assertEqual(self.save_draft(self.titles[3].id).status_code, 409)
        self.assertEqual(self.client.delete('/api/applications/student/rankings?application_round=1').status_code, 200)
        self.assertEqual(self.draft_ids(), [*ids, None, None, None])

    def test_ranking_draft_accepts_only_approved_titles_but_keeps_saved_choices(self):
        first, second, hidden = self.titles[:3]
        hidden.status = FypTitleStatus.pending
        self.db.commit()
        self.assertEqual(self.save_draft(first.id, first.id).status_code, 400)
        self.assertEqual(self.save_draft(hidden.id).status_code, 400)
        self.assertEqual(self.save_draft(*[title.id for title in self.titles], first.id).status_code, 422)
        self.assertIsNone(self.draft_ids())
        self.assertEqual(self.save_draft(first.id).status_code, 200)
        first.status = FypTitleStatus.draft
        self.db.commit()
        self.assertEqual(self.save_draft(first.id, second.id).status_code, 200)
        self.assertEqual(self.draft_ids(), [first.id, second.id, None, None, None])

    def test_historical_rows_do_not_receive_round_two_scores_and_lecturer_pending_count_updates(self):
        self.rank(status='Rejected')
        self.open_round_two()
        current = self.rank(number=2)
        self.actor = self.lecturer
        score = {'student_id': self.student.id, 'fyp_title_id': self.titles[0].id,
            'application_round': 2, 'allocation_score': 77, 'suitability_score': 88}
        with patch('app.routers.application.generate_allocation', return_value={'candidate_scores': [score]}):
            records = self.client.get(f'/api/applications/lecturer/titles/{self.titles[0].id}/applicants').json()
        by_round = {r['application_round']: r for r in records}
        self.assertIsNone(by_round[1]['allocation_score'])
        self.assertEqual(by_round[2]['allocation_score'], 77)
        titles = self.client.get('/api/fyp-titles/lecturer/mine').json()
        self.assertEqual(next(t for t in titles if t['id'] == self.titles[0].id)['pending_applicant_count'], 1)
        current.review_status = 'Rejected'
        self.db.commit()
        titles = self.client.get('/api/fyp-titles/lecturer/mine').json()
        self.assertEqual(next(t for t in titles if t['id'] == self.titles[0].id)['pending_applicant_count'], 0)

    def test_recommendation_pool_excludes_history_successes_and_uses_remaining_capacity(self):
        self.rank(status='Rejected')
        self.open_round_two()
        self.rank(number=2)
        self.rank(number=1, student=self.other_student)
        self.db.add(StudentProjectAllocation(student_user_id=self.other_student.id,
            supervisor_user_id=self.lecturer.id, source_type='ranked_title', fyp_title_id=self.titles[0].id,
            project_title=self.titles[0].title, is_active=True))
        self.db.commit()
        rows = fetch_allocation_data(self.db)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['application_round'], 2)
        self.assertEqual(rows[0]['student_id'], self.student.id)
        self.assertEqual(rows[0]['quota'], 1)


if __name__ == '__main__':
    unittest.main()
