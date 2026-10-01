import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db import Base
from app.models.application import StudentOwnProposal
from app.models.lecturer_profile import LecturerProfile
from app.models.student_profile import StudentDocument, StudentProfile
from app.models.topic_review import TopicProposalVersion
from app.models.user import User, UserRole
from app.routers.application import get_lecturer_own_proposals, preview_own_proposal_student_document, review_own_proposal, submit_my_own_proposal, view_own_proposal_student_document
from app.schemas.application import OwnProposalCreateRequest, OwnProposalResponse, OwnProposalReviewRequest
from app.services.profile_completion import NO_PROJECT_EXPERIENCE


class OwnProposalResubmissionTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite:///:memory:')
        Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine, autoflush=False)()
        self.student = self.user('Student', UserRole.student)
        self.lecturers = [self.user(f'Lecturer{index}', UserRole.lecturer) for index in range(7)]
        self.db.add(StudentProfile(
            user_id=self.student.id, full_name='Student Test', matric_number='WIA230001',
            programme='Software Engineering', cgpa=3.5, email=self.student.email,
            technical_skills='Python', tools_proficiency='React', completed_courses='Database',
            project_experience=NO_PROJECT_EXPERIENCE,
        ))
        for lecturer in self.lecturers:
            self.db.add(LecturerProfile(user_id=lecturer.id, department='Department of Software Engineering'))
        self.db.commit()
        self.initial = [self.submit(lecturer, f'Original topic {index}') for index, lecturer in enumerate(self.lecturers[:5])]

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def user(self, name, role):
        user = User(first_name=name, last_name='Test', email=f'{name}@test.local',
                    password_hash='test', role=role, is_active=True)
        self.db.add(user)
        self.db.flush()
        return user

    def submit(self, lecturer, title='Revised topic', description='Updated project scope'):
        return submit_my_own_proposal(OwnProposalCreateRequest(
            lecturer_user_id=lecturer.id, title=title, description=description, outcome='Working prototype',
        ), self.db, self.student)

    def reject(self, index=0):
        return review_own_proposal(self.initial[index]['id'], OwnProposalReviewRequest(
            status='Rejected', lecturer_response='Please revise the scope.',
        ), self.db, self.lecturers[index])

    def active_count(self):
        return self.db.query(StudentOwnProposal).filter(
            StudentOwnProposal.student_id == self.student.id, StudentOwnProposal.status != 'Rejected',
        ).count()

    def assert_limit_rejects(self, lecturer):
        with self.assertRaises(HTTPException) as caught:
            self.submit(lecturer)
        self.assertEqual(caught.exception.status_code, 400)
        self.assertIn('5 active', caught.exception.detail)
        self.db.rollback()

    def test_five_active_proposals_block_another_lecturer(self):
        self.assert_limit_rejects(self.lecturers[5])
        self.assertEqual(self.active_count(), 5)

    def test_rejection_releases_a_slot_for_another_lecturer_and_keeps_history(self):
        self.reject()
        self.assertEqual(self.active_count(), 4)
        replacement = self.submit(self.lecturers[5])
        self.assertEqual(replacement['status'], 'Submitted')
        self.assertEqual(self.active_count(), 5)
        self.assertEqual(self.db.query(StudentOwnProposal).count(), 6)
        self.assertEqual(self.db.get(StudentOwnProposal, self.initial[0]['id']).status, 'Rejected')

    def test_rejected_title_can_be_revised_for_the_same_lecturer(self):
        self.reject()
        revised = self.submit(self.lecturers[0], 'Revised topic', 'Revised detailed scope')
        self.assertEqual(revised['id'], self.initial[0]['id'])
        self.assertEqual(revised['title'], 'Revised topic')
        self.assertEqual(revised['description'], 'Revised detailed scope')
        self.assertEqual(revised['status'], 'Submitted')
        self.assertIsNone(revised['lecturer_response'])
        self.assertIsNone(revised['reviewed_at'])
        self.assertGreater(revised['submitted_at'], self.initial[0]['submitted_at'])
        self.assertEqual(self.active_count(), 5)
        self.assertEqual(self.db.query(StudentOwnProposal).count(), 5)
        versions = self.db.query(TopicProposalVersion).filter_by(topic_key=f"student:{revised['id']}").all()
        self.assertEqual({version.title for version in versions}, {'Original topic 0', 'Revised topic'})

    def test_resubmitting_to_rejected_lecturer_cannot_exceed_limit_after_slot_is_used(self):
        self.reject()
        self.submit(self.lecturers[5])
        self.assert_limit_rejects(self.lecturers[0])
        self.assertEqual(self.active_count(), 5)
        self.assertEqual(self.db.get(StudentOwnProposal, self.initial[0]['id']).status, 'Rejected')

    def test_another_rejection_frees_another_slot_despite_more_than_five_history_rows(self):
        self.reject(0)
        self.submit(self.lecturers[5])
        self.reject(1)
        self.submit(self.lecturers[6])
        self.assertEqual(self.active_count(), 5)
        self.assertEqual(self.db.query(StudentOwnProposal).count(), 7)

    def test_an_active_proposal_cannot_be_replaced_without_rejection(self):
        self.reject(0)
        with self.assertRaises(HTTPException) as caught:
            self.submit(self.lecturers[1])
        self.assertIn('already submitted', caught.exception.detail)
        self.db.rollback()
        self.assertEqual(self.db.get(StudentOwnProposal, self.initial[1]['id']).title, 'Original topic 1')

    def test_other_active_statuses_still_use_a_slot(self):
        for row, status in zip(self.initial, ['Submitted', 'Pending', 'Under Review', 'Approved', 'Revision Requested']):
            self.db.get(StudentOwnProposal, row['id']).status = status
        self.db.commit()
        self.assert_limit_rejects(self.lecturers[5])

    def test_lecturer_receives_current_profile_experience_and_uploaded_documents(self):
        profile = self.db.query(StudentProfile).filter_by(user_id=self.student.id).one()
        profile.technical_skills = 'Python, React'
        profile.completed_courses = 'Algorithms, Databases'
        profile.project_experience = 'Built an internship scheduling tool.'
        document = StudentDocument(
            student_user_id=self.student.id, document_type='portfolio',
            original_filename='portfolio.pdf', stored_filename='stored-portfolio.pdf',
            file_path='unused-for-list.pdf', content_type='application/pdf', size_bytes=100,
        )
        self.db.add(document)
        self.db.commit()
        snapshot = {'screening_available': False, 'screening_error': None, 'threshold': .5, 'topics': []}
        with patch('app.routers.application.lock_topic_registry'), patch('app.routers.application.screen_topics', return_value=snapshot):
            rows = get_lecturer_own_proposals(self.db, self.lecturers[0])
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['student_technical_skills'], 'Python, React')
        self.assertEqual(rows[0]['student_completed_courses'], 'Algorithms, Databases')
        self.assertEqual(rows[0]['student_project_experience'], 'Built an internship scheduling tool.')
        self.assertEqual(rows[0]['student_uploaded_documents'], [{'id': document.id, 'name': 'portfolio.pdf'}])
        self.assertEqual(OwnProposalResponse.model_validate(rows[0]).student_uploaded_documents[0].name, 'portfolio.pdf')

    def test_document_view_is_limited_to_own_proposal_student_and_lecturer(self):
        with TemporaryDirectory() as directory:
            file_path = Path(directory) / 'portfolio.txt'
            file_path.write_text('Student portfolio', encoding='utf-8')
            document = StudentDocument(
                student_user_id=self.student.id, document_type='portfolio',
                original_filename='portfolio.txt', stored_filename='stored-portfolio.txt',
                file_path=str(file_path), content_type='text/plain', size_bytes=file_path.stat().st_size,
            )
            other_student = self.user('OtherStudent', UserRole.student)
            other_document = StudentDocument(
                student_user_id=other_student.id, document_type='portfolio',
                original_filename='other.txt', stored_filename='stored-other.txt',
                file_path=str(file_path), content_type='text/plain', size_bytes=file_path.stat().st_size,
            )
            self.db.add_all([document, other_document])
            self.db.commit()
            proposal_id = self.initial[0]['id']
            response = view_own_proposal_student_document(proposal_id, document.id, self.db, self.lecturers[0])
            self.assertEqual(response.path, str(file_path))
            with self.assertRaises(HTTPException) as unsupported:
                preview_own_proposal_student_document(proposal_id, document.id, self.db, self.lecturers[0])
            self.assertEqual(unsupported.exception.status_code, 415)
            for lecturer, document_id, expected_status in (
                (self.lecturers[1], document.id, 404),
                (self.lecturers[0], other_document.id, 404),
                (self.student, document.id, 403),
            ):
                with self.assertRaises(HTTPException) as caught:
                    view_own_proposal_student_document(proposal_id, document_id, self.db, lecturer)
                self.assertEqual(caught.exception.status_code, expected_status)
                with self.assertRaises(HTTPException) as preview_caught:
                    preview_own_proposal_student_document(proposal_id, document_id, self.db, lecturer)
                self.assertEqual(preview_caught.exception.status_code, expected_status)


if __name__ == '__main__':
    unittest.main()
