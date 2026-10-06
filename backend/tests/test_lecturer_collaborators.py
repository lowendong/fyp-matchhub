import unittest
from datetime import datetime

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db import Base
from app.models.application import StudentOwnProposal
from app.models.collaborator_request import CollaboratorRequest
from app.models.collaborator_tracking import ProjectCollaboratorAssignment
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.panel_assignment import StudentProjectAllocation
from app.models.student_profile import StudentProfile
from app.models.user import User, UserRole
from app.routers.collaborator_requests import ReviewInput, lecturer_requests, review_request


class LecturerCollaboratorsTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite:///:memory:')
        Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine)()
        self.supervisor = self.user('Supervisor', UserRole.lecturer)
        self.other_supervisor = self.user('OtherSupervisor', UserRole.lecturer)
        self.coordinator = self.user('Coordinator', UserRole.coordinator)

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def user(self, name, role):
        row = User(first_name=name, last_name='Test', email=f'{name.lower()}@example.com',
                   password_hash='test', role=role, is_active=True)
        self.db.add(row)
        self.db.flush()
        return row

    def project(self, name, source='own_proposal', supervisor=None, active=True, request_status='approved'):
        supervisor = supervisor or self.supervisor
        student = self.user(name, UserRole.student)
        if source == 'ranked_title':
            title = FypTitle(lecturer_user_id=supervisor.id, title=f'{name} ranked project',
                             quota=1, status=FypTitleStatus.approved)
        else:
            title = StudentOwnProposal(student_id=student.id, lecturer_user_id=supervisor.id,
                                       title=f'{name} own project', status='Approved')
        self.db.add(title)
        self.db.flush()
        allocation = StudentProjectAllocation(
            student_user_id=student.id, supervisor_user_id=supervisor.id, source_type=source,
            fyp_title_id=title.id if source == 'ranked_title' else None,
            own_proposal_id=title.id if source == 'own_proposal' else None,
            project_title=title.title, is_active=active,
        )
        self.db.add(allocation)
        self.db.flush()
        request = CollaboratorRequest(
            project_allocation_id=allocation.id, student_user_id=student.id,
            name=f'{name} Partner', email=f'{name.lower()}.partner@example.com',
            consent_confirmed=True, status=request_status,
            reviewed_at=datetime.utcnow() if request_status == 'approved' else None,
            reviewed_by_user_id=self.coordinator.id if request_status == 'approved' else None,
        )
        self.db.add(request)
        self.db.commit()
        return student, allocation, request

    def test_both_pathways_include_approved_contacts_before_account_registration(self):
        student, ranked_project, ranked_request = self.project('Ranked', source='ranked_title')
        self.db.add(StudentProfile(user_id=student.id, full_name='Ranked Student Profile', matric_number='R001'))
        _, own_project, own_request = self.project('Own')

        rows = lecturer_requests(self.db, self.supervisor)['requests']
        by_source = {row['source_type']: row for row in rows}
        self.assertEqual(set(by_source), {'ranked_title', 'own_proposal'})
        self.assertEqual(by_source['ranked_title']['project_allocation_id'], ranked_project.id)
        self.assertEqual(by_source['ranked_title']['project_title'], ranked_project.project_title)
        self.assertEqual(by_source['ranked_title']['student_name'], 'Ranked Student Profile')
        self.assertEqual(by_source['ranked_title']['matric_number'], 'R001')
        self.assertEqual(by_source['ranked_title']['name'], ranked_request.name)
        self.assertEqual(by_source['ranked_title']['email'], ranked_request.email)
        self.assertEqual(by_source['own_proposal']['project_title'], own_project.project_title)
        self.assertEqual(by_source['own_proposal']['student_name'], 'Own Test')
        self.assertIsNone(by_source['own_proposal']['matric_number'])
        self.assertEqual(by_source['own_proposal']['email'], own_request.email)
        self.assertEqual(self.db.query(ProjectCollaboratorAssignment).count(), 0)

    def test_excludes_pending_rejected_inactive_and_other_supervisors(self):
        _, _, visible = self.project('Visible')
        self.project('Pending', request_status='pending')
        self.project('Rejected', request_status='rejected')
        self.project('Inactive', active=False)
        _, _, unrelated = self.project('Other', supervisor=self.other_supervisor)
        unrelated.email = self.supervisor.email
        self.db.commit()

        rows = lecturer_requests(self.db, self.supervisor)['requests']
        self.assertEqual([row['id'] for row in rows], [visible.id])
        self.assertEqual([row['id'] for row in lecturer_requests(self.db, self.other_supervisor)['requests']], [unrelated.id])

    def test_coordinator_approval_and_revocation_update_supervisor_list(self):
        _, _, request = self.project('Workflow', request_status='pending')
        self.assertEqual(lecturer_requests(self.db, self.supervisor)['requests'], [])
        review_request(request.id, ReviewInput(decision='approved'), self.db, self.coordinator)
        self.assertEqual([row['id'] for row in lecturer_requests(self.db, self.supervisor)['requests']], [request.id])
        review_request(request.id, ReviewInput(decision='rejected', note='Contact changed'), self.db, self.coordinator)
        self.assertEqual(lecturer_requests(self.db, self.supervisor)['requests'], [])

    def test_only_lecturer_accounts_can_read_the_list(self):
        self.project('Restricted')
        for user in (self.coordinator, self.user('Student', UserRole.student), self.user('Partner', UserRole.collaborator)):
            with self.subTest(role=user.role), self.assertRaises(HTTPException) as error:
                lecturer_requests(self.db, user)
            self.assertEqual(error.exception.status_code, 403)


if __name__ == '__main__':
    unittest.main()
