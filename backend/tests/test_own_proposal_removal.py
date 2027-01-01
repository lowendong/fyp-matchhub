import unittest
from datetime import datetime, timedelta
from unittest.mock import patch

import numpy as np
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.models.application import StudentFypRanking, StudentOwnProposal
from app.models.deadline_event import DeadlineEvent
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.lecturer_profile import LecturerProfile
from app.models.panel_assignment import StudentProjectAllocation
from app.models.student_profile import StudentProfile
from app.models.topic_review import TopicClearance
from app.models.user import User, UserRole
from app.routers.application import router
from app.routers.auth import get_current_user
from app.services.deadline_policy import ASSIGNED_ELSEWHERE_REASON, ranking_locked
from app.services.profile_completion import NO_PROJECT_EXPERIENCE


class OwnProposalRemovalTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite:///:memory:',
            connect_args={'check_same_thread': False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine, autoflush=False)()
        self.student = self.user('Student', UserRole.student)
        self.viewer = self.user('Viewer', UserRole.student)
        self.lecturers = [self.user(f'Lecturer{index}', UserRole.lecturer) for index in range(4)]
        for lecturer in self.lecturers:
            self.db.add(LecturerProfile(user_id=lecturer.id, department='Department of Software Engineering'))
        self.proposal = self.proposal_for(self.lecturers[0], 'Academic planning assistant')
        self.other = self.proposal_for(self.lecturers[1], 'Library assistant')
        self.manual = self.proposal_for(self.lecturers[2], 'Manual rejection', 'Rejected', 'Please revise the scope.')
        self.withdrawn = self.proposal_for(self.lecturers[3], 'Withdrawn proposal', 'Withdrawn')
        self.db.commit()
        self.actor = self.lecturers[0]
        app = FastAPI()
        app.include_router(router, prefix='/api')
        app.dependency_overrides[get_db] = lambda: self.db
        app.dependency_overrides[get_current_user] = lambda: self.actor
        self.client = TestClient(app)
        embeddings = patch('app.services.topic_similarity.encode_proposals',
            side_effect=lambda texts: np.tile([1., 0.], (len(texts), 1)))
        embeddings.start()
        self.addCleanup(embeddings.stop)

    def tearDown(self):
        self.client.close()
        self.db.close()
        self.engine.dispose()

    def user(self, name, role):
        user = User(first_name=name, last_name='Test', email=f'{name}@test.local',
            password_hash='test', role=role, is_active=True)
        self.db.add(user)
        self.db.flush()
        return user

    def proposal_for(self, lecturer, title, status='Submitted', reason=None, student=None):
        proposal = StudentOwnProposal(student_id=(student or self.student).id, lecturer_user_id=lecturer.id,
            title=title, description='Help students plan their work.', expected_outcome='Working prototype',
            tools='React, Python', potential_collaborator='Faculty office', status=status, decision_reason=reason)
        self.db.add(proposal)
        self.db.flush()
        return proposal

    def rows(self):
        response = self.client.get('/api/applications/lecturer/own-proposals')
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def request_approval(self, proposal):
        row = next(row for row in self.rows() if row['id'] == proposal.id)
        review = row['similarity_review']
        return self.client.patch(f'/api/applications/lecturer/own-proposals/{proposal.id}', json={
            'status': 'Approved', 'content_hash': review['content_hash'], 'review_token': review['review_token'],
        })

    def approve(self):
        response = self.request_approval(self.proposal)
        self.assertEqual(response.status_code, 200, response.text)
        return self.db.query(StudentProjectAllocation).filter_by(own_proposal_id=self.proposal.id, is_active=True).one()

    def remove(self, allocation_id=None):
        url = f'/api/applications/lecturer/own-proposals/{self.proposal.id}/allocation'
        return self.client.delete(url, params={} if allocation_id is None else {'allocation_id': allocation_id})

    def test_quota_limits_approvals_while_students_can_still_submit(self):
        quota_url = '/api/applications/lecturer/own-proposals/quota'
        lecturer = self.lecturers[0]
        self.assertEqual(self.client.get(quota_url).json(), {'proposal_quota': 2})
        self.assertEqual(self.client.put(quota_url, json={'proposal_quota': 1}).json(), {'proposal_quota': 1})
        allocation = self.approve()

        self.db.add(StudentProfile(
            user_id=self.viewer.id, full_name='Viewer Test', matric_number='WIA230002',
            programme='Software Engineering', cgpa=3.5, email=self.viewer.email,
            technical_skills='Python', tools_proficiency='React', completed_courses='Database',
            project_experience=NO_PROJECT_EXPERIENCE,
        ))
        self.db.commit()
        self.actor = self.viewer
        self.assertEqual(self.client.put(quota_url, json={'proposal_quota': 2}).status_code, 403)
        response = self.client.post('/api/applications/student/own-proposals', json={
            'lecturer_user_id': lecturer.id, 'title': 'Second student project', 'description': 'Plan work.',
            'outcome': 'An evaluated prototype', 'collaborator': 'Faculty office', 'tools': 'Python',
        })
        self.assertEqual(response.status_code, 200, response.text)
        second = self.db.get(StudentOwnProposal, response.json()['id'])
        supervisors = self.client.get('/api/applications/student/own-proposals/lecturers')
        self.assertEqual(supervisors.status_code, 200, supervisors.text)
        summary = next(item for item in supervisors.json() if item['id'] == lecturer.id)
        self.assertEqual(summary['proposal_quota'], 1)
        self.assertEqual({item['status'] for item in summary['submissions']}, {'Approved', 'Submitted'})
        submissions_by_id = {item['id']: item for item in summary['submissions']}
        self.assertEqual(submissions_by_id[second.id]['student_matric_number'], 'WIA230002')
        self.assertIsNone(submissions_by_id[self.proposal.id]['student_matric_number'])
        for submission in summary['submissions']:
            self.assertEqual(set(submission), {'id', 'student_matric_number', 'submitted_at', 'status', 'application_round'})
        self.assertEqual(summary['own_submission']['title'], 'Second student project')

        self.actor = lecturer
        blocked = self.request_approval(second)
        self.assertEqual(blocked.status_code, 409, blocked.text)
        self.assertIn('approval limit of 1', blocked.json()['detail'])
        self.db.rollback()
        self.assertEqual(second.status, 'Submitted')
        self.assertEqual(self.db.query(StudentProjectAllocation).filter_by(is_active=True).count(), 1)
        self.assertEqual(self.client.put(quota_url, json={'proposal_quota': 0}).status_code, 409)
        self.db.rollback()
        self.assertEqual(self.client.get(quota_url).json(), {'proposal_quota': 1})
        self.assertEqual(self.remove(allocation.id).status_code, 200)
        self.assertEqual(self.request_approval(second).status_code, 200)

    def test_legacy_over_limit_approvals_survive_and_block_new_approvals(self):
        lecturer = self.lecturers[0]
        for index in range(3):
            self.proposal_for(lecturer, f'Legacy project {index}', 'Approved', student=self.user(f'Legacy{index}', UserRole.student))
        self.db.commit()
        blocked = self.request_approval(self.proposal)
        self.assertEqual(blocked.status_code, 409, blocked.text)
        self.db.rollback()
        self.assertEqual(self.db.query(StudentOwnProposal).filter_by(lecturer_user_id=lecturer.id, status='Approved').count(), 3)
        quota_url = '/api/applications/lecturer/own-proposals/quota'
        self.assertEqual(self.client.put(quota_url, json={'proposal_quota': 4}).status_code, 200)
        self.approve()

    def test_removal_returns_to_pending_and_releases_allocation_without_deleting_history(self):
        allocation = self.approve()
        original = (self.proposal.title, self.proposal.description, self.proposal.submitted_at)
        row = self.rows()[0]
        self.assertTrue(row['can_remove_approval'])
        self.assertFalse(row['can_review'])
        self.assertEqual(row['project_allocation_id'], allocation.id)
        response = self.remove(allocation.id)
        self.assertEqual(response.status_code, 200, response.text)
        self.db.expire_all()
        self.assertEqual(self.proposal.status, 'Pending')
        self.assertEqual((self.proposal.title, self.proposal.description, self.proposal.submitted_at), original)
        self.assertEqual(self.proposal.decision_reason, 'Approval removed by supervisor.')
        self.assertIsNone(self.proposal.lecturer_response)
        self.assertFalse(allocation.is_active)
        self.assertEqual(self.db.query(StudentProjectAllocation).count(), 1)
        latest = self.rows()[0]
        self.assertFalse(latest['can_remove_approval'])
        self.assertIsNone(latest['project_allocation_id'])
        self.assertTrue(latest['can_review'])
        self.assertTrue(latest['similarity_review']['review_token'])
        self.assertEqual(self.db.query(TopicClearance).order_by(TopicClearance.id.desc()).first().decision, 'revision')
        self.actor = self.student
        state = self.client.get('/api/applications/student/application-state').json()
        self.assertFalse(state['has_title'])
        self.assertIsNone(state['confirmed_project'])
        self.actor = self.viewer
        self.assertEqual(self.client.get('/api/applications/student/own-proposals/approved').json(), [])

    def test_reapproval_creates_new_allocation_and_old_button_cannot_remove_it(self):
        original = self.approve()
        original_id = original.id
        self.assertEqual(self.remove(original_id).status_code, 200)
        self.assertEqual(self.remove(original_id).status_code, 409)
        current = self.approve()
        self.assertNotEqual(current.id, original_id)
        for stale_id in (original_id, 0):
            response = self.remove(stale_id)
            self.assertEqual(response.status_code, 409)
            self.db.rollback()
            self.assertTrue(current.is_active)
            self.assertEqual(self.proposal.status, 'Approved')
        self.assertEqual(self.remove(current.id).status_code, 200)
        self.assertEqual(self.db.query(StudentProjectAllocation).count(), 2)

    def test_only_owning_lecturer_can_remove_approval(self):
        allocation = self.approve()
        for actor, code in ((self.student, 403), (self.lecturers[1], 404)):
            self.actor = actor
            self.assertEqual(self.remove(allocation.id).status_code, code)
            self.db.rollback()
            self.assertTrue(allocation.is_active)
        self.actor = self.lecturers[0]
        self.assertEqual(self.client.delete('/api/applications/lecturer/own-proposals/999/allocation').status_code, 404)

    def test_pending_rejected_and_withdrawn_proposals_cannot_be_removed_as_approvals(self):
        for status in ('Submitted', 'Pending', 'Rejected', 'Withdrawn'):
            with self.subTest(status=status):
                self.proposal.status = status
                self.db.commit()
                self.assertEqual(self.remove().status_code, 409)
                self.db.rollback()
                self.assertEqual(self.proposal.status, status)

    def test_legacy_approval_without_allocation_can_be_removed(self):
        self.proposal.status = 'Approved'
        self.db.commit()
        row = self.rows()[0]
        self.assertTrue(row['can_remove_approval'])
        self.assertIsNone(row['project_allocation_id'])
        self.assertEqual(self.remove(0).status_code, 200)
        self.assertEqual(self.proposal.status, 'Pending')
        self.assertEqual(self.db.query(StudentProjectAllocation).count(), 0)

    def test_other_automatic_choices_reopen_but_manual_decisions_and_closed_rounds_stay(self):
        title = FypTitle(lecturer_user_id=self.lecturers[1].id, title='Ranked title',
            status=FypTitleStatus.approved, quota=2)
        self.db.add(title)
        self.db.flush()
        first_round = StudentFypRanking(student_id=self.student.id, fyp_title_id=title.id, rank_position=1)
        closed_round = StudentFypRanking(student_id=self.student.id, fyp_title_id=title.id,
            rank_position=1, application_round=2)
        now = datetime.utcnow()
        # Only Round 1 is in review. Round 2 has no schedule, so its choice stays closed.
        self.db.add_all([first_round, closed_round,
            DeadlineEvent(title='Ranking', activity_id='student_ranking', policy_key='student_ranking:0',
                opens_at=now - timedelta(days=3), closes_at=now - timedelta(days=2)),
            DeadlineEvent(title='Review', activity_id='lecturer_ranking_review', policy_key='lecturer_ranking_review:0',
                opens_at=now - timedelta(days=1), closes_at=now + timedelta(days=1))])
        self.db.commit()
        allocation = self.approve()
        self.assertEqual(self.other.status, 'Rejected')
        self.assertEqual(first_round.decision_reason, ASSIGNED_ELSEWHERE_REASON)
        self.assertEqual(self.remove(allocation.id).status_code, 200)
        self.assertEqual(self.other.status, 'Pending')
        self.assertIsNone(self.other.decision_reason)
        self.assertEqual(self.manual.status, 'Rejected')
        self.assertEqual(self.manual.decision_reason, 'Please revise the scope.')
        self.assertEqual(self.withdrawn.status, 'Withdrawn')
        self.assertEqual(first_round.review_status, 'Pending')
        self.assertEqual(closed_round.review_status, 'Rejected')
        self.assertTrue(ranking_locked(self.db, 0, application_round=1))

    def test_student_cutoff_and_retired_review_cutoff_do_not_block_own_title_removal(self):
        allocation = self.approve()
        now = datetime.utcnow()
        for activity in ('student_own_title_submission', 'lecturer_proposal_review'):
            self.db.add(DeadlineEvent(title=activity, activity_id=activity, policy_key=f'{activity}:0',
                opens_at=now - timedelta(days=3), closes_at=now - timedelta(days=1)))
        self.db.commit()
        self.assertEqual(self.remove(allocation.id).status_code, 200)
        self.assertEqual(self.proposal.status, 'Pending')
        self.assertTrue(self.rows()[0]['can_review'])

    def test_removal_leaves_other_students_allocation_active(self):
        allocation = self.approve()
        other_proposal = StudentOwnProposal(student_id=self.viewer.id, lecturer_user_id=self.lecturers[0].id,
            title='Other confirmed title', status='Approved')
        self.db.add(other_proposal)
        self.db.flush()
        other_allocation = StudentProjectAllocation(student_user_id=self.viewer.id,
            supervisor_user_id=self.lecturers[0].id, source_type='own_proposal',
            own_proposal_id=other_proposal.id, project_title=other_proposal.title, is_active=True)
        self.db.add(other_allocation)
        self.db.commit()
        self.assertEqual(self.remove(allocation.id).status_code, 200)
        self.assertTrue(other_allocation.is_active)
        self.assertEqual(other_proposal.status, 'Approved')


if __name__ == '__main__':
    unittest.main()
