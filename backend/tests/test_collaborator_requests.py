import unittest
from datetime import datetime, timedelta
from unittest.mock import patch
from fastapi import HTTPException, Request
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db import Base
from app.models.user import User, UserRole
from app.models.application import StudentOwnProposal
from app.models.panel_assignment import StudentProjectAllocation
from app.models.collaborator_request import CollaboratorRequest, CollaboratorEmailVerification
from app.models.collaborator_tracking import ProjectCollaboratorAssignment
from app.models.fyp_title import FypTitle
from app.routers.collaborator_requests import (
    ApproveAllInput, RequestInput, ReviewInput, approve_all_requests, coordinator_request_project,
    review_request, student_request, submit_request,
)
from app.routers.collaborator_progress import get_collaborator_project_progress
from app.routers.auth import register
from app.schemas.auth import UserCreate
from app.services.collaborator_verification import issue_code, digest_code


class CollaboratorRequestWorkflowTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite:///:memory:')
        Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine)()
        self.http_request = Request({"type": "http", "client": ("127.0.0.1", 0)})
        self.student = self.user('Student', UserRole.student)
        self.coordinator = self.user('Coordinator', UserRole.coordinator)
        self.supervisor = self.user('Supervisor', UserRole.lecturer)
        self.partner = self.user('Partner', UserRole.collaborator)
        proposal = StudentOwnProposal(student_id=self.student.id, lecturer_user_id=self.supervisor.id, title='Own project', status='Approved')
        self.db.add(proposal)
        self.db.flush()
        self.project = StudentProjectAllocation(student_user_id=self.student.id, supervisor_user_id=self.supervisor.id, source_type='own_proposal', own_proposal_id=proposal.id, project_title=proposal.title)
        self.db.add(self.project)
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def user(self, name, role):
        user = User(first_name=name, last_name='Test', email=name.lower() + '@example.com', password_hash='test', role=role, is_active=True)
        self.db.add(user)
        self.db.flush()
        return user

    def submit(self, email=None):
        return submit_request(RequestInput(name='Partner', email=email or self.partner.email, consent_confirmed=True), self.db, self.student)['request']

    def approve(self, request):
        return review_request(request['id'], ReviewInput(decision='approved'), self.db, self.coordinator)

    def submit_for_another_student(self, name):
        student = self.user(name, UserRole.student)
        proposal = StudentOwnProposal(student_id=student.id, lecturer_user_id=self.supervisor.id,
                                      title=f'{name} project', status='Approved')
        self.db.add(proposal)
        self.db.flush()
        allocation = StudentProjectAllocation(student_user_id=student.id, supervisor_user_id=self.supervisor.id,
                                              source_type='own_proposal', own_proposal_id=proposal.id, project_title=proposal.title)
        self.db.add(allocation)
        self.db.commit()
        payload = RequestInput(name='Partner', email=self.partner.email, consent_confirmed=True)
        return submit_request(payload, self.db, student)['request']

    def test_pending_approval_active_and_revocation(self):
        request = self.submit()
        self.assertEqual(request['status'], 'pending')
        with self.assertRaises(HTTPException) as error:
            self.submit('replacement@example.com')
        self.assertEqual(error.exception.status_code, 409)
        self.assertEqual(student_request(self.db, self.student)['request'], request)
        self.assertEqual(get_collaborator_project_progress(self.db, self.partner)['projects'], [])
        self.assertEqual(self.approve(request)['status'], 'active')
        self.assertEqual(len(get_collaborator_project_progress(self.db, self.partner)['projects']), 1)
        with self.assertRaises(HTTPException):
            self.submit('replacement@example.com')
        with self.assertRaises(HTTPException) as stale:
            review_request(request['id'], ReviewInput(decision='rejected', expected_status='pending'), self.db, self.coordinator)
        self.assertEqual(stale.exception.status_code, 409)
        rejected = review_request(request['id'], ReviewInput(decision='rejected', expected_status='active'), self.db, self.coordinator)
        self.assertEqual(rejected['status'], 'rejected')
        self.assertIsNone(rejected['review_note'])
        self.assertEqual(get_collaborator_project_progress(self.db, self.partner)['projects'], [])
        self.assertEqual(self.submit('replacement@example.com')['status'], 'pending')

    def test_bulk_approval_is_atomic_and_limited_to_confirmed_pending_requests(self):
        first = self.submit()
        second = self.submit_for_another_student('Second')
        outside = self.submit_for_another_student('Outside')
        payload = ApproveAllInput(requests=[first, second])

        with self.assertRaises(HTTPException) as forbidden:
            approve_all_requests(payload, self.db, self.student)
        self.assertEqual(forbidden.exception.status_code, 403)

        allocation = self.db.get(StudentProjectAllocation, second['project_allocation_id'])
        allocation.is_active = False
        self.db.commit()
        with self.assertRaises(HTTPException) as inactive:
            approve_all_requests(payload, self.db, self.coordinator)
        self.assertEqual(inactive.exception.status_code, 409)
        self.assertEqual(self.db.get(CollaboratorRequest, first['id']).status, 'pending')
        self.assertEqual(self.db.query(ProjectCollaboratorAssignment).count(), 0)

        allocation.is_active = True
        second_row = self.db.get(CollaboratorRequest, second['id'])
        second_row.submitted_at += timedelta(seconds=1)
        self.db.commit()
        with self.assertRaises(HTTPException) as stale:
            approve_all_requests(payload, self.db, self.coordinator)
        self.assertEqual(stale.exception.status_code, 409)

        refreshed = ApproveAllInput(requests=[first, {**second, 'submitted_at': second_row.submitted_at}])
        approved = approve_all_requests(refreshed, self.db, self.coordinator)['requests']
        self.assertEqual([(row['id'], row['status']) for row in approved], [(first['id'], 'active'), (second['id'], 'active')])
        self.assertEqual(self.db.get(CollaboratorRequest, outside['id']).status, 'pending')
        self.assertEqual(self.db.query(ProjectCollaboratorAssignment).count(), 2)

    def test_new_account_requires_approval_and_email_ownership(self):
        email = 'new.partner@example.com'
        payload = UserCreate(first_name='New', last_name='Partner', email=email, password='Example123!', role=UserRole.collaborator, verification_code='123456')
        with self.assertRaises(HTTPException):
            register(payload, self.http_request, self.db)
        request = self.submit(email)
        self.assertEqual(self.approve(request)['status'], 'approved')
        with self.assertRaises(HTTPException):
            register(payload, self.http_request, self.db)
        with patch('app.services.collaborator_verification.secrets.randbelow', return_value=123456), patch('app.services.collaborator_verification.send_registration_code') as send:
            issue_code(self.db, email)
            send.assert_called_once_with(email, '123456')
        self.assertNotEqual(self.db.get(CollaboratorEmailVerification, email).code_hash, '123456')
        with self.assertRaises(HTTPException):
            register(payload.model_copy(update={'verification_code': '999999'}), self.http_request, self.db)
        result = register(payload, self.http_request, self.db)
        account = self.db.get(User, result.user.id)
        self.assertEqual(len(get_collaborator_project_progress(self.db, account)['projects']), 1)
        self.assertIsNone(self.db.get(CollaboratorEmailVerification, email))
        self.assertEqual(student_request(self.db, self.student)['request']['status'], 'active')

    def test_role_and_project_boundaries(self):
        request = self.submit()
        for user in (self.student, self.partner):
            with self.assertRaises(HTTPException) as error:
                review_request(request['id'], ReviewInput(decision='approved'), self.db, user)
            self.assertEqual(error.exception.status_code, 403)
        unrelated = self.user('Unrelated', UserRole.student)
        self.db.commit()
        self.assertIsNone(student_request(self.db, unrelated)['request'])
        with self.assertRaises(HTTPException):
            submit_request(RequestInput(name='X', email=self.partner.email, consent_confirmed=True), self.db, unrelated)
        self.approve(request)
        other = self.user('OtherPartner', UserRole.collaborator)
        self.db.commit()
        self.assertEqual(get_collaborator_project_progress(self.db, other)['projects'], [])
        self.project.is_active = False
        self.db.commit()
        self.assertEqual(get_collaborator_project_progress(self.db, self.partner)['projects'], [])

    def test_coordinator_reads_active_request_project_details_for_both_pathways(self):
        proposal = self.db.get(StudentOwnProposal, self.project.own_proposal_id)
        proposal.description = 'Student proposal description'
        own_request = self.submit()
        own_details = coordinator_request_project(own_request['id'], self.db, self.coordinator)
        self.assertEqual(own_details['source_type'], 'own_proposal')
        self.assertEqual(own_details['description'], proposal.description)
        self.assertEqual(own_details['supervisor_name'], 'Supervisor Test')

        ranked_student = self.user('RankedStudent', UserRole.student)
        title = FypTitle(lecturer_user_id=self.supervisor.id, title='Ranked project', required_skills='Python')
        self.db.add(title)
        self.db.flush()
        allocation = StudentProjectAllocation(
            student_user_id=ranked_student.id, supervisor_user_id=self.supervisor.id,
            source_type='ranked_title', fyp_title_id=title.id, project_title=title.title,
        )
        self.db.add(allocation)
        self.db.commit()
        ranked_request = submit_request(RequestInput(name='Partner', email=self.partner.email, consent_confirmed=True),
                                        self.db, ranked_student)['request']
        ranked_details = coordinator_request_project(ranked_request['id'], self.db, self.coordinator)
        self.assertEqual(ranked_details['project_title'], title.title)
        self.assertEqual(ranked_details['required_skills'], 'Python')

        with self.assertRaises(HTTPException) as forbidden:
            coordinator_request_project(own_request['id'], self.db, self.student)
        self.assertEqual(forbidden.exception.status_code, 403)
        allocation.is_active = False
        self.db.commit()
        with self.assertRaises(HTTPException) as missing:
            coordinator_request_project(ranked_request['id'], self.db, self.coordinator)
        self.assertEqual(missing.exception.status_code, 404)

    def test_lecturer_uses_existing_account_without_changing_role(self):
        lecturer = self.user('InternalPartner', UserRole.lecturer)
        self.db.commit()
        self.approve(self.submit(lecturer.email))
        self.assertEqual(len(get_collaborator_project_progress(self.db, lecturer)['projects']), 1)
        self.assertEqual(lecturer.role, UserRole.lecturer)

    def test_supervisor_cannot_be_collaborator_and_legacy_link_has_no_access(self):
        with self.assertRaises(HTTPException):
            self.submit(self.supervisor.email)
        self.db.add(ProjectCollaboratorAssignment(project_allocation_id=self.project.id, collaborator_user_id=self.partner.id))
        self.db.commit()
        self.assertEqual(get_collaborator_project_progress(self.db, self.partner)['projects'], [])

    def test_email_failure_expiry_and_retry_limit(self):
        email = 'new@example.com'
        self.approve(self.submit(email))
        with patch('app.services.collaborator_verification.send_registration_code', side_effect=RuntimeError('offline')):
            with self.assertRaises(HTTPException) as error:
                issue_code(self.db, email)
            self.assertEqual(error.exception.status_code, 503)
        self.assertIsNone(self.db.get(CollaboratorEmailVerification, email))
        with patch('app.services.collaborator_verification.send_registration_code'):
            issue_code(self.db, email)
            with self.assertRaises(HTTPException) as error:
                issue_code(self.db, email)
            self.assertEqual(error.exception.status_code, 429)
        row = self.db.get(CollaboratorEmailVerification, email)
        row.code_hash = digest_code(email, '123456')
        row.expires_at = datetime.utcnow() - timedelta(seconds=1)
        self.db.commit()
        payload = UserCreate(first_name='New', last_name='Test', email=email, password='Example123!', role=UserRole.collaborator, verification_code='123456')
        with self.assertRaises(HTTPException):
            register(payload, self.http_request, self.db)
        row.expires_at = datetime.utcnow() + timedelta(minutes=10)
        row.attempts = 5
        self.db.commit()
        with self.assertRaises(HTTPException):
            register(payload, self.http_request, self.db)
        with self.assertRaises(HTTPException):
            register(payload.model_copy(update={'role': UserRole.lecturer}), self.http_request, self.db)


if __name__ == '__main__':
    unittest.main()

