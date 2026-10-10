import unittest
from datetime import datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import numpy as np
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db import Base
from app.models.application import INACTIVE_OWN_PROPOSAL_STATUSES, StudentOwnProposal
from app.models.deadline_event import DeadlineEvent
from app.models.lecturer_profile import LecturerProfile
from app.models.panel_assignment import StudentProjectAllocation
from app.models.student_profile import StudentDocument, StudentProfile
from app.models.topic_review import TopicProposalVersion
from app.models.user import User, UserRole
from app.routers.application import get_lecturer_own_proposals, get_my_application_state, get_proposal_lecturers, preview_own_proposal_student_document, review_own_proposal, submit_my_own_proposal, view_own_proposal_student_document, withdraw_my_own_proposal
from app.schemas.application import OwnProposalCreateRequest, OwnProposalResponse, OwnProposalReviewRequest
from app.services.profile_completion import NO_PROJECT_EXPERIENCE
from app.services.deadline_policy import activity_state
from app.services.topic_similarity import load_topics


class OwnProposalRequiredFieldsTest(unittest.TestCase):
    def payload(self):
        return {
            'lecturer_user_id': 1, 'title': 'Academic planning assistant',
            'collaborator': 'Faculty office', 'tools': 'React, Python',
            'description': 'Help students plan their courses.', 'outcome': 'Working prototype',
        }

    def test_each_proposal_field_rejects_missing_null_empty_and_whitespace(self):
        for field in ('title', 'collaborator', 'tools', 'description', 'outcome'):
            for value in (None, '', ' \t\r\n '):
                with self.subTest(field=field, value=value):
                    payload = {**self.payload(), field: value}
                    with self.assertRaises(ValidationError) as caught:
                        OwnProposalCreateRequest(**payload)
                    self.assertIn((field,), [error['loc'] for error in caught.exception.errors()])
            with self.subTest(field=field, missing=True):
                payload = self.payload()
                del payload[field]
                with self.assertRaises(ValidationError):
                    OwnProposalCreateRequest(**payload)

    def test_complete_proposal_trims_all_required_fields(self):
        payload = self.payload()
        request = OwnProposalCreateRequest(**{
            field: f'  {value}  ' if isinstance(value, str) else value
            for field, value in payload.items()
        })
        for field, value in payload.items():
            self.assertEqual(getattr(request, field), value)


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
            collaborator='Faculty office', tools='React, Python',
        ), self.db, self.student)

    def reject(self, index=0):
        return review_own_proposal(self.initial[index]['id'], OwnProposalReviewRequest(
            status='Rejected', lecturer_response='Please revise the scope.',
        ), self.db, self.lecturers[index])

    def active_count(self):
        return self.db.query(StudentOwnProposal).filter(
            StudentOwnProposal.student_id == self.student.id, StudentOwnProposal.status.notin_(INACTIVE_OWN_PROPOSAL_STATUSES),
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

    def test_withdraw_preserves_text_and_releases_slot_until_latest_resubmission(self):
        original = self.initial[0]
        withdrawn = withdraw_my_own_proposal(original['id'], self.db, self.student)
        self.assertEqual(withdrawn['status'], 'Withdrawn')
        self.assertEqual(withdrawn['decision_reason'], 'Proposal withdrawn.')
        self.assertEqual(withdrawn['title'], original['title'])
        self.assertEqual(withdrawn['description'], original['description'])
        self.assertEqual(withdrawn['submitted_at'], original['submitted_at'])
        self.assertEqual(self.active_count(), 4)
        revised = self.submit(self.lecturers[0], 'Better topic', 'Better detailed scope')
        self.assertEqual(revised['id'], original['id'])
        self.assertEqual(revised['status'], 'Submitted')
        self.assertEqual(revised['title'], 'Better topic')
        self.assertEqual(revised['description'], 'Better detailed scope')
        self.assertGreater(revised['submitted_at'], original['submitted_at'])
        self.assertIsNone(revised['decision_reason'])
        self.assertIsNone(revised['reviewed_at'])
        self.assertEqual(self.active_count(), 5)
        self.assertEqual(self.db.query(StudentOwnProposal).count(), 5)

    def test_withdrawn_proposal_is_hidden_from_lecturer_but_retained_for_student_editing(self):
        proposal_id = self.initial[0]['id']
        withdraw_my_own_proposal(proposal_id, self.db, self.student)
        supervisor = next(row for row in get_proposal_lecturers(self.db, self.student) if row['id'] == self.lecturers[0].id)
        self.assertEqual(supervisor['submissions'], [])
        self.assertEqual(supervisor['own_submission']['id'], proposal_id)
        self.assertEqual(supervisor['own_submission']['status'], 'Withdrawn')
        with patch('app.routers.application.screen_topics', return_value={'screening_available': True, 'screening_error': None, 'threshold': .5, 'topics': []}):
            self.assertEqual(get_lecturer_own_proposals(self.db, self.lecturers[0]), [])
        self.assertNotIn(f'student:{proposal_id}', [topic['key'] for topic in load_topics(self.db)])
        with self.assertRaises(HTTPException) as caught:
            self.reject(0)
        self.assertEqual(caught.exception.status_code, 409)
        self.assertIn('withdrawn', caught.exception.detail)

    def test_withdrawal_checks_owner_role_and_final_decision(self):
        proposal_id = self.initial[0]['id']
        other_student = self.user('OtherStudent', UserRole.student)
        self.db.commit()
        for actor, expected in ((other_student, 404), (self.lecturers[0], 403)):
            with self.assertRaises(HTTPException) as caught:
                withdraw_my_own_proposal(proposal_id, self.db, actor)
            self.assertEqual(caught.exception.status_code, expected)
            self.db.rollback()
        for status in ('Approved', 'Rejected'):
            self.db.get(StudentOwnProposal, proposal_id).status = status
            self.db.commit()
            with self.assertRaises(HTTPException) as caught:
                withdraw_my_own_proposal(proposal_id, self.db, self.student)
            self.assertEqual(caught.exception.status_code, 409)
            self.db.rollback()
            self.assertEqual(self.db.get(StudentOwnProposal, proposal_id).status, status)

    def test_withdrawal_and_resubmission_obey_submission_window(self):
        now = datetime.utcnow()
        event = DeadlineEvent(title='Own title submission', activity_id='student_own_title_submission',
                              opens_at=now - timedelta(days=2), closes_at=now - timedelta(days=1))
        self.db.add(event)
        self.db.commit()
        with self.assertRaises(HTTPException) as caught:
            withdraw_my_own_proposal(self.initial[0]['id'], self.db, self.student)
        self.assertEqual(caught.exception.status_code, 409)
        self.db.rollback()
        self.assertEqual(self.db.get(StudentOwnProposal, self.initial[0]['id']).status, 'Submitted')
        event.closes_at = now + timedelta(days=1)
        self.db.commit()
        withdraw_my_own_proposal(self.initial[0]['id'], self.db, self.student)
        event.opens_at = now + timedelta(hours=1)
        self.db.commit()
        with self.assertRaises(HTTPException) as caught:
            self.submit(self.lecturers[0])
        self.assertEqual(caught.exception.status_code, 409)

    def test_withdrawn_slots_and_pathway_lock_follow_active_applications(self):
        withdraw_my_own_proposal(self.initial[0]['id'], self.db, self.student)
        self.submit(self.lecturers[5])
        self.assert_limit_rejects(self.lecturers[0])
        self.assertEqual(self.active_count(), 5)
        for proposal in self.db.query(StudentOwnProposal).filter(StudentOwnProposal.status != 'Withdrawn').all():
            withdraw_my_own_proposal(proposal.id, self.db, self.student)
        self.assertEqual(self.active_count(), 0)
        self.assertTrue(activity_state(self.db, 'student_ranking', self.student.id)['can_submit'])
        self.assertIsNone(get_my_application_state(self.db, self.student)['selected_pathway'])

    def test_newer_withdrawn_history_cannot_replace_an_active_legacy_proposal(self):
        original = self.initial[0]
        self.db.add(StudentOwnProposal(
            student_id=self.student.id, lecturer_user_id=self.lecturers[0].id,
            application_round=2, title='Withdrawn legacy topic', status='Withdrawn',
            submitted_at=datetime.utcnow() + timedelta(hours=1),
        ))
        self.db.commit()
        supervisor = next(row for row in get_proposal_lecturers(self.db, self.student) if row['id'] == self.lecturers[0].id)
        self.assertEqual(supervisor['own_submission']['id'], original['id'])
        with self.assertRaises(HTTPException) as caught:
            self.submit(self.lecturers[0], 'Attempted replacement')
        self.assertIn('already submitted', caught.exception.detail)
        self.db.rollback()
        self.assertEqual(self.db.get(StudentOwnProposal, original['id']).title, original['title'])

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

    def test_lecturer_can_reject_after_submission_closes_despite_retired_review_windows(self):
        now = datetime.utcnow()
        for opening, closing in ((now - timedelta(days=3), now - timedelta(days=2)),
                                 (now + timedelta(days=2), now + timedelta(days=3))):
            with self.subTest(opening=opening):
                self.db.query(DeadlineEvent).delete()
                self.db.add_all([
                    DeadlineEvent(title='Closed student submission', activity_id='student_own_title_submission',
                        policy_key='student_own_title_submission:0', opens_at=now - timedelta(days=3), closes_at=now - timedelta(days=1)),
                    DeadlineEvent(title='Retired review', activity_id='lecturer_proposal_review',
                        policy_key='lecturer_proposal_review:0', opens_at=opening, closes_at=closing),
                ])
                proposal = self.db.get(StudentOwnProposal, self.initial[0]['id'])
                proposal.status = 'Submitted'
                proposal.reviewed_at = None
                proposal.decision_reason = None
                proposal.lecturer_response = None
                self.db.commit()
                with patch('app.routers.application.screen_topics', return_value={
                    'topics': [], 'screening_available': False, 'screening_error': 'Offline', 'threshold': 0.85,
                }):
                    pending = get_lecturer_own_proposals(self.db, self.lecturers[0])[0]
                self.assertEqual(pending['status'], 'Submitted')
                self.assertTrue(pending['can_review'])
                self.assertNotIn('review_policy', pending)
                self.assertEqual(self.reject()['status'], 'Rejected')

    def test_resubmitted_rejected_proposal_returns_to_lecturer_for_another_decision(self):
        proposal_id = self.initial[0]['id']
        self.reject()
        self.submit(self.lecturers[0], 'Better revised title')
        with patch('app.services.topic_similarity.encode_proposals', side_effect=lambda texts: np.tile([1., 0.], (len(texts), 1))):
            pending = get_lecturer_own_proposals(self.db, self.lecturers[0])[0]
            self.assertEqual(pending['id'], proposal_id)
            self.assertEqual(pending['status'], 'Submitted')
            self.assertEqual(pending['title'], 'Better revised title')
            self.assertTrue(pending['can_review'])
            self.assertIsNone(pending['lecturer_response'])
            self.assertIsNone(pending['decision_reason'])
            self.assertIsNone(pending['reviewed_at'])
            self.assertTrue(pending['similarity_review']['review_token'])
            rejected = self.reject()
            self.assertEqual(rejected['status'], 'Rejected')
            revised = self.submit(self.lecturers[0], 'Final improved title')
            latest = get_lecturer_own_proposals(self.db, self.lecturers[0])[0]
            self.assertEqual(latest['submitted_at'], revised['submitted_at'])
            self.assertTrue(latest['can_review'])
            review = latest['similarity_review']
            now = datetime.utcnow()
            self.db.add_all([
                DeadlineEvent(title='Student cutoff', activity_id='student_own_title_submission',
                    policy_key='student_own_title_submission:0', opens_at=now - timedelta(days=2), closes_at=now - timedelta(days=1)),
                DeadlineEvent(title='Retired review cutoff', activity_id='lecturer_proposal_review',
                    policy_key='lecturer_proposal_review:0', opens_at=now - timedelta(days=2), closes_at=now - timedelta(days=1)),
            ])
            self.db.commit()
            approved = review_own_proposal(proposal_id, OwnProposalReviewRequest(
                status='Approved', content_hash=review['content_hash'], review_token=review['review_token'],
            ), self.db, self.lecturers[0])
            self.assertEqual(approved['status'], 'Approved')
            allocation = self.db.query(StudentProjectAllocation).filter_by(student_user_id=self.student.id).one()
            self.assertEqual(allocation.own_proposal_id, proposal_id)
            self.assertEqual(allocation.project_title, 'Final improved title')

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
        for row, status in zip(self.initial, ['Submitted', 'Pending', 'Under Review', 'Pending', 'Revision Requested']):
            self.db.get(StudentOwnProposal, row['id']).status = status
        self.db.commit()
        self.assert_limit_rejects(self.lecturers[5])

    def test_approved_proposal_closes_further_submissions_even_without_allocation_sync(self):
        self.db.get(StudentOwnProposal, self.initial[0]['id']).status = 'Approved'
        self.db.commit()
        with self.assertRaises(HTTPException) as caught:
            self.submit(self.lecturers[5])
        self.assertEqual(caught.exception.status_code, 409)
        self.assertIn('approved title', caught.exception.detail)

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
