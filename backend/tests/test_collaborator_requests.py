import unittest
from datetime import datetime, timedelta
from unittest.mock import patch
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db import Base
from app.models.user import User, UserRole
from app.models.application import StudentOwnProposal
from app.models.panel_assignment import StudentProjectAllocation
from app.models.collaborator_request import CollaboratorRequest, CollaboratorEmailVerification
from app.models.collaborator_tracking import ProjectCollaboratorAssignment
from app.routers.collaborator_requests import RequestInput, ReviewInput, submit_request, review_request, student_request
from app.routers.collaborator_progress import get_collaborator_project_progress
from app.routers.auth import register
from app.schemas.auth import UserCreate
from app.services.collaborator_verification import issue_code, digest_code


class CollaboratorRequestWorkflowTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite:///:memory:')
        Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine)()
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

    def test_pending_approval_active_and_revocation(self):
        request = self.submit()
        self.assertEqual(request['status'], 'pending')
        self.assertEqual(get_collaborator_project_progress(self.db, self.partner)['projects'], [])
        self.assertEqual(self.approve(request)['status'], 'active')
        self.assertEqual(len(get_collaborator_project_progress(self.db, self.partner)['projects']), 1)
        with self.assertRaises(HTTPException):
            self.submit('replacement@example.com')
        review_request(request['id'], ReviewInput(decision='rejected', note='Contact changed'), self.db, self.coordinator)
        self.assertEqual(get_collaborator_project_progress(self.db, self.partner)['projects'], [])
        self.assertEqual(self.submit('replacement@example.com')['status'], 'pending')

    def test_new_account_requires_approval_and_email_ownership(self):
        email = 'new.partner@example.com'
        payload = UserCreate(first_name='New', last_name='Partner', email=email, password='Example123!', role=UserRole.collaborator, verification_code='123456')
        with self.assertRaises(HTTPException):
            register(payload, self.db)
        request = self.submit(email)
        self.assertEqual(self.approve(request)['status'], 'approved')
        with self.assertRaises(HTTPException):
            register(payload, self.db)
        with patch('app.services.collaborator_verification.secrets.randbelow', return_value=123456), patch('app.services.collaborator_verification.send_registration_code') as send:
            issue_code(self.db, email)
            send.assert_called_once_with(email, '123456')
        self.assertNotEqual(self.db.get(CollaboratorEmailVerification, email).code_hash, '123456')
        with self.assertRaises(HTTPException):
            register(payload.model_copy(update={'verification_code': '999999'}), self.db)
        result = register(payload, self.db)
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
            register(payload, self.db)
        row.expires_at = datetime.utcnow() + timedelta(minutes=10)
        row.attempts = 5
        self.db.commit()
        with self.assertRaises(HTTPException):
            register(payload, self.db)
        with self.assertRaises(HTTPException):
            register(payload.model_copy(update={'role': UserRole.lecturer}), self.db)


if __name__ == '__main__':
    unittest.main()

