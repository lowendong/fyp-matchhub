import unittest

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db import Base
from app.models.user import User, UserRole
from app.models.application import StudentOwnProposal
from app.models.lecturer_profile import LecturerProfile
from app.models.panel_assignment import StudentProjectAllocation
from app.routers.application import get_approved_own_proposals
from app.schemas.application import ApprovedOwnProposalResponse


class ApprovedOwnProposalsTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite:///:memory:')
        Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine)()
        self.viewer = self.user('Viewer', UserRole.student)
        self.owner = self.user('Owner', UserRole.student)
        self.lecturer = self.user('Supervisor', UserRole.lecturer)
        self.db.add(LecturerProfile(user_id=self.lecturer.id, full_name='Dr Supervisor', department='Department of Multimedia'))
        self.db.add(StudentOwnProposal(student_id=self.owner.id, lecturer_user_id=self.lecturer.id, title='Approved AR project', status='Approved', description='Build an AR guide.', expected_outcome='Working guide', potential_collaborator='Museum', tools='Unity'))
        self.db.add(StudentOwnProposal(student_id=self.viewer.id, lecturer_user_id=self.lecturer.id, title='Pending project', status='Submitted'))
        self.db.commit()

    def user(self, name, role):
        user = User(first_name=name, last_name='Test', email=f'{name}@example.com', password_hash='test', role=role, is_active=True)
        self.db.add(user)
        self.db.flush()
        return user

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_lists_other_students_approved_titles_only_with_public_details(self):
        rows = get_approved_own_proposals(self.db, self.viewer)
        self.assertEqual(len(rows), 1)
        public = ApprovedOwnProposalResponse(**rows[0]).model_dump()
        self.assertEqual(public['title'], 'Approved AR project')
        self.assertEqual(public['field'], 'Multimedia')
        self.assertEqual(public['lecturer_name'], 'Dr Supervisor')
        self.assertEqual(public['outcome'], 'Working guide')
        self.assertEqual(public['collaborator'], 'Museum')
        self.assertEqual(public['student_name'], 'Owner Test')
        self.assertEqual(public['allocated_count'], 0)
        self.assertEqual(public['quota'], 1)
        self.assertNotIn('student_id', public)
        self.assertNotIn('student_email', public)
        self.assertNotIn('lecturer_response', public)

    def test_student_count_uses_active_allocation(self):
        proposal = self.db.query(StudentOwnProposal).filter_by(status='Approved').one()
        allocation = StudentProjectAllocation(student_user_id=self.owner.id, supervisor_user_id=self.lecturer.id, source_type='own_proposal', own_proposal_id=proposal.id, project_title=proposal.title, is_active=False)
        self.db.add(allocation)
        self.db.commit()
        self.assertEqual(get_approved_own_proposals(self.db, self.viewer)[0]['allocated_count'], 0)
        allocation.is_active = True
        self.db.commit()
        self.assertEqual(get_approved_own_proposals(self.db, self.viewer)[0]['allocated_count'], 1)

    def test_non_student_cannot_browse(self):
        with self.assertRaises(HTTPException) as raised:
            get_approved_own_proposals(self.db, self.lecturer)
        self.assertEqual(raised.exception.status_code, 403)


if __name__ == '__main__':
    unittest.main()
