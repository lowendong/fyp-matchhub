"""Real API persistence tests for activity policies, cutoffs and cohort isolation."""
import unittest
from datetime import date, datetime, timedelta, timezone
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.models.application import StudentFypRanking, StudentOwnProposal
from app.models.lecturer_profile import LecturerProfile
from app.models.deadline_event import AcademicPeriod, AcademicPeriodMembership, DeadlineEvent, DeadlineScopeState
from app.models.fyp_title import FypTitle, FypTitleStatus
from app.models.panel_assignment import PanelAssignment, StudentProjectAllocation
from app.models.student_profile import StudentDocument, StudentProfile
from app.models.user import User, UserRole
from app.routers.auth import get_current_user
from app.routers import academic_submissions, allocation, application, deadlines, fyp_titles, student_profile
from app.schemas.auth import UserOut
from app.seed import seed_demo_users
from app.services.deadline_policy import activity_state, window_state
from app.services.deadline_schema import ensure_deadline_policy_schema

NOW = datetime(2026, 10, 2, 4, 0, tzinfo=timezone.utc)  # 12 noon MYT.


class DeadlinePolicyTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite:///:memory:', connect_args={'check_same_thread': False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.Session = sessionmaker(bind=self.engine, autoflush=False)
        with self.Session() as db:
            users = [User(first_name=role, last_name='Test', email=f'{role}@example.test', password_hash='test', role=role)
                     for role in (UserRole.coordinator, UserRole.lecturer, UserRole.student)]
            db.add_all(users)
            db.flush()
            self.coordinator_id, self.lecturer_id, self.student_id = [user.id for user in users]
            db.add(StudentProfile(user_id=self.student_id, full_name='Student Test', matric_number='U001',
                                  programme='Software Engineering', cgpa=3.5, email='student@example.test',
                                  tools_proficiency='Python', technical_skills='Python', completed_courses='Programming',
                                  project_experience='No prior project, internship, or research experience'))
            title = FypTitle(lecturer_user_id=self.lecturer_id, title='A stable linked title', quota=2, status=FypTitleStatus.approved)
            db.add(title)
            db.flush()
            self.title_id = title.id
            project = StudentProjectAllocation(student_user_id=self.student_id, supervisor_user_id=self.lecturer_id,
                                               source_type='ranked_title', fyp_title_id=title.id,
                                               project_title=title.title, is_active=True)
            db.add(project)
            db.add(DeadlineScopeState(scope_id=0, revision=0))
            db.commit()
        self.actor_id = self.coordinator_id
        app = FastAPI()
        for module in (deadlines, application, fyp_titles, academic_submissions, allocation, student_profile):
            app.include_router(module.router, prefix='/api')

        def database():
            with self.Session() as db:
                yield db

        def actor():
            with self.Session() as db:
                return db.get(User, self.actor_id)

        app.dependency_overrides[get_db] = database
        app.dependency_overrides[get_current_user] = actor
        self.client = TestClient(app)
        clock = patch('app.services.deadline_policy.utc_now', return_value=NOW)
        clock.start()
        self.addCleanup(clock.stop)
        # Approval records a score; these tests check deadlines, not scoring.
        scores = patch('app.routers.application.generate_allocation', return_value={'allocations': [], 'candidate_scores': []})
        scores.start()
        self.addCleanup(scores.stop)

    def tearDown(self):
        self.client.close()
        self.engine.dispose()

    def policy_payload(self, activity='final_report', **changes):
        value = {'title': 'Any display title', 'activity_id': activity,
                 'opens_at': (NOW - timedelta(days=1)).isoformat(),
                 'closes_at': (NOW + timedelta(hours=1)).isoformat()}
        value.update(changes)
        return value

    def create_policy(self, activity='final_report', **changes):
        self.actor_id = self.coordinator_id
        response = self.client.post('/api/deadlines/coordinator', json=self.policy_payload(activity, **changes))
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def report_write(self, kind='final_report', link='https://example.test/report', phase=1):
        self.actor_id = self.student_id
        return self.client.put(f'/api/academic-project/student/submissions/{kind}',
                               params={'project_phase': phase} if phase != 1 else None, json={'link_url': link})

    def enable_rankings(self):
        with self.Session() as db:
            db.query(StudentProjectAllocation).delete()
            db.commit()

    def start_review(self, ranking_policy_id):
        """Close student ranking now and open the lecturer review window."""
        self.actor_id = self.coordinator_id
        closed = self.client.put(f"/api/deadlines/coordinator/{ranking_policy_id}",
                                 json=self.policy_payload('student_ranking', closes_at=NOW.isoformat()))
        self.assertEqual(closed.status_code, 200, closed.text)
        return self.create_policy('lecturer_ranking_review', opens_at=NOW.isoformat())

    def ranking_write(self, withdraw=False):
        self.actor_id = self.student_id
        if withdraw:
            return self.client.delete('/api/applications/student/rankings')
        return self.client.post('/api/applications/student/rankings', json={'ranked_title_ids': [self.title_id]})

    def prepare_own_proposals(self):
        self.enable_rankings()
        with self.Session() as db:
            db.add(LecturerProfile(user_id=self.lecturer_id, department='Department of Software Engineering'))
            db.commit()

    def own_proposal_write(self, title='Student proposed project'):
        self.actor_id = self.student_id
        return self.client.post('/api/applications/student/own-proposals', json={
            'lecturer_user_id': self.lecturer_id, 'title': title,
            'description': 'A student proposed project.', 'outcome': 'An evaluated prototype.',
        })

    def profile_write(self, skills='Python, SQL'):
        self.actor_id = self.student_id
        return self.client.put('/api/student/me/profile', json={'technical_skills': skills})

    def saved_skills(self):
        with self.Session() as db:
            return db.query(StudentProfile).filter_by(user_id=self.student_id).one().technical_skills

    def test_profile_stays_editable_without_a_profile_deadline(self):
        self.create_policy('student_ranking', closes_at=NOW.isoformat())
        self.assertEqual(self.profile_write().status_code, 200)
        self.assertEqual(self.saved_skills(), 'Python, SQL')

    def test_closed_profile_window_blocks_every_profile_change_but_allows_viewing(self):
        with self.Session() as db:
            document = StudentDocument(student_user_id=self.student_id, document_type='cv', original_filename='cv.txt',
                                       stored_filename='cv.txt', file_path='missing/cv.txt', size_bytes=2, extracted_text='CV')
            db.add(document)
            db.commit()
            document_id = document.id
        saved = self.create_policy('student_profile', closes_at=NOW.isoformat())
        self.assertEqual(saved['status'], 'Closed')
        self.actor_id = self.student_id
        with patch('app.routers.student_profile.extract_text_from_file') as read, \
                patch('app.routers.student_profile.extract_student_profile') as extract:
            blocked = [
                self.profile_write(),
                self.client.post('/api/student/me/documents/extract', files={'file': ('new.txt', b'New CV', 'text/plain')}),
                self.client.delete(f'/api/student/me/documents/{document_id}'),
            ]
            read.assert_not_called()
            extract.assert_not_called()
        for response in blocked:
            self.assertEqual(response.status_code, 409, response.text)
            self.assertIn('Student Profile: Closed', response.json()['detail'])
        self.assertEqual(self.saved_skills(), 'Python')
        self.assertEqual(self.client.get('/api/student/me/profile').status_code, 200)
        self.assertEqual([row['id'] for row in self.client.get('/api/student/me/documents').json()], [document_id])
        # The photo is account decoration, not part of the assessed profile.
        user = UserOut(id=self.student_id, first_name='Student', last_name='Test', email='student@example.com',
                       role=UserRole.student, is_active=True)
        with patch('app.routers.student_profile.clear_profile_picture', return_value=user) as clear:
            self.assertEqual(self.client.delete('/api/student/me/profile-picture').status_code, 200)
            clear.assert_called_once()

    def test_profile_window_opens_and_can_be_extended(self):
        saved = self.create_policy('student_profile', opens_at=(NOW + timedelta(minutes=1)).isoformat())
        early = self.profile_write()
        self.assertEqual(early.status_code, 409)
        self.assertIn('Not open yet', early.json()['detail'])
        self.actor_id = self.coordinator_id
        opened = self.client.put(f"/api/deadlines/coordinator/{saved['id']}", json=self.policy_payload('student_profile'))
        self.assertEqual(opened.status_code, 200, opened.text)
        self.assertEqual(self.profile_write().status_code, 200)

    def test_profile_deadline_is_shown_to_students_and_has_one_window(self):
        saved = self.create_policy('student_profile', closes_at=NOW.isoformat())
        duplicate = self.client.post('/api/deadlines/coordinator', json=self.policy_payload('student_profile'))
        self.assertEqual(duplicate.status_code, 409)
        rounds = self.client.post('/api/deadlines/coordinator', json=self.policy_payload('student_profile', application_round=2))
        self.assertEqual(rounds.status_code, 422)
        self.actor_id = self.student_id
        listed = self.client.get('/api/deadlines/student').json()
        self.assertEqual([(row['id'], row['submission_status']) for row in listed], [(saved['id'], None)])
        self.assertFalse(self.client.get('/api/deadlines/policies/me').json()['student_profile']['can_submit'])
        self.actor_id = self.lecturer_id
        self.assertNotIn('student_profile', self.client.get('/api/deadlines/policies/me').json())
        with self.Session() as db:
            # Callers may pass the current ranking round; the profile has none.
            state = activity_state(db, 'student_profile', self.student_id, NOW, application_round=2)
        self.assertEqual((state['deadline_id'], state['status']), (saved['id'], 'Closed'))

    def test_profile_deadline_can_be_overridden_for_one_cohort(self):
        self.create_policy('student_profile', closes_at=NOW.isoformat())
        self.assertEqual(self.profile_write().status_code, 409)
        self.actor_id = self.coordinator_id
        period = self.client.post('/api/deadlines/coordinator/periods', json={'semester': 'Sem 2', 'cohort': '2026'}).json()
        self.client.put('/api/deadlines/coordinator/period-memberships',
                        json={'user_ids': [self.student_id], 'academic_period_id': period['id']})
        self.create_policy('student_profile', academic_period_id=period['id'])
        self.assertEqual(self.profile_write().status_code, 200)

    def test_profile_save_does_not_hold_the_shared_deadline_lock(self):
        self.create_policy('student_profile')
        with self.Session() as db:
            before = db.get(DeadlineScopeState, 0).revision
        self.assertEqual(self.profile_write().status_code, 200)
        with self.Session() as db:
            self.assertEqual(db.get(DeadlineScopeState, 0).revision, before)

    def test_own_title_window_controls_new_submission_and_resubmission_but_allows_reviews(self):
        self.prepare_own_proposals()
        saved = self.create_policy('student_own_title_submission', title='Pathway 2 applications',
            opens_at=(NOW + timedelta(hours=1)).isoformat(), closes_at=(NOW + timedelta(hours=2)).isoformat())
        self.assertEqual(self.own_proposal_write().status_code, 409)
        self.assertEqual(self.client.get('/api/deadlines/student').json()[0]['submission_status'], 'Not submitted')
        with self.Session() as db:
            self.assertEqual(db.query(StudentOwnProposal).count(), 0)
        with patch('app.services.deadline_policy.utc_now', return_value=NOW + timedelta(hours=1)):
            submitted = self.own_proposal_write()
            self.assertEqual(submitted.status_code, 200, submitted.text)
            proposal_id = submitted.json()['id']
            self.assertEqual(self.client.get('/api/deadlines/student').json()[0]['submission_status'], 'Submitted')
        with patch('app.services.deadline_policy.utc_now', return_value=NOW + timedelta(hours=2)):
            for review_status in ('Rejected', 'Revision Requested'):
                if review_status == 'Rejected':
                    self.actor_id = self.lecturer_id
                    review = self.client.patch(f'/api/applications/lecturer/own-proposals/{proposal_id}', json={
                        'status': review_status, 'lecturer_response': 'Please revise the project.',
                    })
                    self.assertEqual(review.status_code, 200, review.text)
                else:
                    # Older revision-request records can also be resubmitted.
                    # The current review menu does not create this status.
                    with self.Session() as db:
                        db.get(StudentOwnProposal, proposal_id).status = review_status
                        db.commit()
                blocked = self.own_proposal_write(title='Blocked replacement')
                self.assertEqual(blocked.status_code, 409)
                self.assertIn('Student Own Title Submission: Closed', blocked.json()['detail'])
                with self.Session() as db:
                    proposal = db.get(StudentOwnProposal, proposal_id)
                    self.assertEqual(proposal.title, 'Student proposed project')
                    self.assertEqual(proposal.status, review_status)
                    self.assertEqual(db.query(StudentOwnProposal).count(), 1)
            self.actor_id = self.coordinator_id
            changed = self.client.put(f"/api/deadlines/coordinator/{saved['id']}", json=self.policy_payload(
                'student_own_title_submission', title='Renamed application window',
                closes_at=(NOW + timedelta(hours=4)).isoformat()))
            self.assertEqual(changed.status_code, 200, changed.text)
            reopened = self.own_proposal_write(title='Allowed revision')
            self.assertEqual(reopened.status_code, 200, reopened.text)
            self.assertEqual(reopened.json()['id'], proposal_id)
            self.assertEqual(reopened.json()['title'], 'Allowed revision')

    def test_own_title_policy_is_independent_from_supervisor_titles_and_ranking(self):
        self.prepare_own_proposals()
        self.create_policy('lecturer_title_submission', closes_at=NOW.isoformat())
        self.create_policy('student_ranking', closes_at=NOW.isoformat())
        saved = self.create_policy('student_own_title_submission', title='Ranking in the display title is irrelevant')
        self.assertEqual(self.own_proposal_write().status_code, 200)
        policies = self.client.get('/api/deadlines/policies/me').json()
        self.assertEqual(policies['student_ranking']['status'], 'Closed')
        self.assertEqual(policies['student_own_title_submission']['status'], 'Open')
        self.actor_id = self.coordinator_id
        updated = self.client.put(f"/api/deadlines/coordinator/{saved['id']}", json=self.policy_payload(
            'student_own_title_submission', closes_at=NOW.isoformat()))
        self.assertEqual(updated.status_code, 200)
        self.actor_id = self.lecturer_id
        lecturer_policies = self.client.get('/api/deadlines/policies/me').json()
        self.assertEqual(set(lecturer_policies), {'lecturer_title_submission'})
        self.assertEqual(lecturer_policies['lecturer_title_submission']['status'], 'Closed')

    def test_scoped_own_title_deadline_overrides_default_and_deleted_policy_falls_back(self):
        self.prepare_own_proposals()
        self.create_policy('student_own_title_submission', closes_at=NOW.isoformat())
        period = self.client.post('/api/deadlines/coordinator/periods', json={'semester': 'S1', 'cohort': 'Own titles'}).json()
        scoped = self.create_policy('student_own_title_submission', academic_period_id=period['id'])
        self.assertEqual(self.own_proposal_write().status_code, 409)
        self.actor_id = self.coordinator_id
        self.assertEqual(self.client.put('/api/deadlines/coordinator/period-memberships', json={
            'user_ids': [self.student_id], 'academic_period_id': period['id'],
        }).status_code, 200)
        submitted = self.own_proposal_write()
        self.assertEqual(submitted.status_code, 200, submitted.text)
        self.actor_id = self.coordinator_id
        self.assertEqual(self.client.delete(f"/api/deadlines/coordinator/{scoped['id']}").status_code, 204)
        self.actor_id = self.lecturer_id
        self.assertEqual(self.client.patch(f"/api/applications/lecturer/own-proposals/{submitted.json()['id']}", json={
            'status': 'Rejected',
        }).status_code, 200)
        self.assertEqual(self.own_proposal_write().status_code, 409)

    def test_coordinator_change_immediately_controls_report_creation_and_replacement(self):
        saved = self.create_policy()
        self.assertEqual(self.report_write().status_code, 200)
        self.actor_id = self.coordinator_id
        closed = self.policy_payload(closes_at=NOW.isoformat())
        changed = self.client.put(f"/api/deadlines/coordinator/{saved['id']}", json=closed)
        self.assertEqual(changed.status_code, 200, changed.text)
        self.assertEqual(changed.json()['status'], 'Closed')
        self.assertEqual(self.report_write(link='https://example.test/replaced').status_code, 409)
        state = self.client.get('/api/academic-project/student/submissions').json()
        self.assertEqual(state['submissions']['final_report']['link_url'], 'https://example.test/report')
        self.assertFalse(state['policies']['final_report']['can_submit'])
        self.actor_id = self.coordinator_id
        self.assertEqual(self.client.put(f"/api/deadlines/coordinator/{saved['id']}", json=self.policy_payload()).status_code, 200)
        self.assertEqual(self.report_write(link='https://example.test/reopened').status_code, 200)

    def test_six_academic_project_deadlines_are_independent(self):
        kinds = ('monitoring', 'viva', 'final_report')
        first_phase = {kind: self.create_policy(kind, project_phase=1) for kind in kinds}
        second_phase = {kind: self.create_policy(kind, project_phase=2, closes_at=NOW.isoformat()) for kind in kinds}
        duplicate = self.client.post('/api/deadlines/coordinator', json=self.policy_payload('monitoring', project_phase=2))
        self.assertEqual(duplicate.status_code, 409)
        invalid = self.client.post('/api/deadlines/coordinator', json=self.policy_payload('student_ranking', project_phase=2))
        self.assertEqual(invalid.status_code, 422)

        self.actor_id = self.student_id
        policies = self.client.get('/api/deadlines/policies/me').json()
        self.assertEqual(len(self.client.get('/api/deadlines/student').json()), 6)
        for kind in kinds:
            self.assertEqual(policies['academic_projects']['1'][kind]['deadline_id'], first_phase[kind]['id'])
            self.assertEqual(policies['academic_projects']['2'][kind]['deadline_id'], second_phase[kind]['id'])
            self.assertEqual(self.report_write(kind, phase=1).status_code, 200)
            self.assertEqual(self.report_write(kind, phase=2).status_code, 409)
        calendar = self.client.get('/api/deadlines/student').json()
        self.assertEqual({(event['project_phase'], event['status'], event['submission_status']) for event in calendar},
                         {(1, 'Open', 'Submitted'), (2, 'Closed', 'Not submitted')})

        self.actor_id = self.coordinator_id
        update = self.client.put(f"/api/deadlines/coordinator/{second_phase['monitoring']['id']}",
                                 json=self.policy_payload('monitoring', project_phase=2))
        self.assertEqual(update.status_code, 200, update.text)
        self.assertEqual(self.report_write('monitoring', phase=2).status_code, 200)
        self.assertEqual(self.report_write('viva', phase=2).status_code, 409)
        state = self.client.get('/api/academic-project/student/submissions', params={'project_phase': 2}).json()
        self.assertTrue(state['policies']['monitoring']['can_submit'])
        self.assertEqual(state['policies']['monitoring']['deadline_id'], second_phase['monitoring']['id'])

    def test_academic_project_deadlines_keep_shared_and_period_fallbacks(self):
        shared = self.create_policy('viva', closes_at=NOW.isoformat())
        phase_two = self.create_policy('viva', project_phase=2)
        self.assertEqual(self.report_write('viva', phase=1).status_code, 409)
        self.assertEqual(self.report_write('viva', phase=2).status_code, 200)
        events = self.client.get('/api/deadlines/student').json()
        self.assertEqual({(event['id'], event['project_phase']) for event in events}, {(shared['id'], 1), (phase_two['id'], 2)})

        self.actor_id = self.coordinator_id
        period = self.client.post('/api/deadlines/coordinator/periods', json={'semester': 'S1', 'cohort': 'A'}).json()
        scoped = self.create_policy('viva', academic_period_id=period['id'], closes_at=NOW.isoformat())
        scoped_phase_two = self.create_policy('viva', academic_period_id=period['id'], project_phase=2)
        assigned = self.client.put('/api/deadlines/coordinator/period-memberships', json={
            'user_ids': [self.student_id], 'academic_period_id': period['id'],
        })
        self.assertEqual(assigned.status_code, 200)
        self.actor_id = self.student_id
        events = self.client.get('/api/deadlines/student').json()
        self.assertEqual({(event['id'], event['project_phase']) for event in events}, {(scoped['id'], 1), (scoped_phase_two['id'], 2)})
        self.actor_id = self.coordinator_id
        self.assertEqual(self.client.delete(f"/api/deadlines/coordinator/{scoped_phase_two['id']}").status_code, 204)
        self.assertEqual(self.report_write('viva', phase=2).status_code, 409)
        events = self.client.get('/api/deadlines/student').json()
        self.assertEqual([(event['id'], event['project_phase']) for event in events], [(scoped['id'], None)])

    def test_academic_project_phases_keep_links_and_published_results_separate(self):
        self.actor_id = self.student_id
        endpoint = '/api/academic-project/student/submissions'
        phase_two = {'project_phase': 2}
        with self.Session() as db:
            panel = User(first_name='Panel', last_name='Lecturer', email='panel@example.test',
                         password_hash='test', role=UserRole.lecturer)
            db.add(panel)
            db.flush()
            panel_id = panel.id
            project = db.query(StudentProjectAllocation).filter_by(student_user_id=self.student_id).one()
            db.add(PanelAssignment(project_allocation_id=project.id, panel_one_user_id=panel_id,
                                   panel_two_user_id=self.coordinator_id, created_by_user_id=self.coordinator_id,
                                   status='published'))
            db.commit()

        links = ['https://example.test/project-1', 'https://example.test/project-2']
        for phase, link in enumerate(links, start=1):
            for kind in academic_submissions.SUBMISSION_TYPES:
                saved = self.client.put(f'{endpoint}/{kind}', params={'project_phase': phase}, json={'link_url': link})
                self.assertEqual(saved.status_code, 200, saved.text)
                self.assertEqual(saved.json()['submissions'][kind]['project_phase'], phase)
        first = self.client.get(endpoint).json()
        second = self.client.get(endpoint, params=phase_two).json()
        for kind in academic_submissions.SUBMISSION_TYPES:
            self.assertEqual(first['submissions'][kind]['link_url'], links[0])
            self.assertEqual(second['submissions'][kind]['link_url'], links[1])
            self.assertNotEqual(first['submissions'][kind]['id'], second['submissions'][kind]['id'])
        self.assertEqual(self.client.get(endpoint, params={'project_phase': 3}).status_code, 422)

        self.actor_id = panel_id
        evaluation_endpoint = '/api/academic-project/lecturer/submissions'
        rows = self.client.get(evaluation_endpoint).json()['submissions']
        self.assertEqual({(row['project_phase'], row['submission_type']) for row in rows},
                         {(phase, kind) for phase in (1, 2) for kind in ('monitoring', 'viva')})
        submission_id = second['submissions']['monitoring']['id']
        published = self.client.post(f'{evaluation_endpoint}/{submission_id}/evaluation/publish', json={
            'overall_result': 'Satisfactory',
            'criteria': {item['code']: 'Satisfactory' for item in academic_submissions.MONITORING_RUBRIC},
        })
        self.assertEqual(published.status_code, 200, published.text)
        self.actor_id = self.student_id
        self.assertIsNone(self.client.get(endpoint).json()['results']['monitoring']['panel_1'])
        result = self.client.get(endpoint, params=phase_two).json()['results']['monitoring']['panel_1']
        self.assertEqual(result['submission_id'], submission_id)

    def test_delete_removes_policy_but_preserves_submission_and_frees_activity_key(self):
        saved = self.create_policy()
        self.assertEqual(self.report_write().status_code, 200)
        self.actor_id = self.coordinator_id
        self.client.put(f"/api/deadlines/coordinator/{saved['id']}", json=self.policy_payload(closes_at=NOW.isoformat()))
        self.assertEqual(self.report_write(link='https://example.test/blocked').status_code, 409)
        self.actor_id = self.coordinator_id
        deleted = self.client.delete(f"/api/deadlines/coordinator/{saved['id']}")
        self.assertEqual(deleted.status_code, 204, deleted.text)
        self.assertEqual(deleted.content, b'')
        self.assertEqual(self.client.get('/api/deadlines/coordinator').json(), [])
        self.actor_id = self.student_id
        state = self.client.get('/api/academic-project/student/submissions').json()
        self.assertEqual(state['submissions']['final_report']['link_url'], 'https://example.test/report')
        self.assertTrue(state['policies']['final_report']['can_submit'])
        self.assertEqual(self.report_write(link='https://example.test/updated').status_code, 200)
        replacement = self.create_policy(closes_at=NOW.isoformat())
        self.assertEqual(replacement['status'], 'Closed')
        self.assertEqual(self.report_write().status_code, 409)

    def test_delete_legacy_events_is_not_blocked_by_an_unrelated_invalid_schedule(self):
        from app.services.deadline_policy import policy_key
        with self.Session() as db:
            rows = [
                DeadlineEvent(title='Ranking decisions', activity_id='lecturer_ranking_review', application_round=1,
                    policy_key=policy_key('lecturer_ranking_review', 0), opens_at=NOW, closes_at=NOW + timedelta(days=1)),
                DeadlineEvent(title='Ranking submissions', activity_id='student_ranking', application_round=1,
                    policy_key=policy_key('student_ranking', 0), opens_at=NOW - timedelta(days=1), closes_at=NOW + timedelta(hours=1)),
                DeadlineEvent(title='Own Title', activity_id='student_own_title_submission', application_round=1,
                    policy_key=policy_key('student_own_title_submission', 0), opens_at=NOW - timedelta(days=2), closes_at=NOW - timedelta(days=1)),
                DeadlineEvent(title='Own Title', activity_id='student_ranking', application_round=2,
                    policy_key=policy_key('student_ranking', 0, 2), opens_at=NOW + timedelta(days=1), closes_at=NOW + timedelta(days=2)),
            ]
            db.add_all(rows)
            db.commit()
            kept_ids = [rows[0].id, rows[1].id]
            deleted_ids = [rows[2].id, rows[3].id]
        # The first-round decision starts before ranking submissions finish.
        # It must not block cleanup of either of the unrelated legacy rows.
        for event_id in deleted_ids:
            response = self.client.delete(f'/api/deadlines/coordinator/{event_id}')
            self.assertEqual(response.status_code, 204, response.text)
        self.assertEqual([row['id'] for row in self.client.get('/api/deadlines/coordinator').json()], kept_ids)
        with self.Session() as db:
            self.assertEqual(db.query(StudentProjectAllocation).count(), 1)
        invalid_write = self.client.post('/api/deadlines/coordinator', json=self.policy_payload('final_report'))
        self.assertEqual(invalid_write.status_code, 409, 'Create/update schedule validation must remain enforced')

    def test_delete_is_coordinator_only_and_missing_events_return_not_found(self):
        saved = self.create_policy('general')
        for actor_id in (self.student_id, self.lecturer_id):
            self.actor_id = actor_id
            self.assertEqual(self.client.delete(f"/api/deadlines/coordinator/{saved['id']}").status_code, 403)
        self.actor_id = self.coordinator_id
        self.assertEqual(len(self.client.get('/api/deadlines/coordinator').json()), 1)
        self.assertEqual(self.client.delete('/api/deadlines/coordinator/99999').status_code, 404)
        self.assertEqual(self.client.delete(f"/api/deadlines/coordinator/{saved['id']}").status_code, 204)
        self.assertEqual(self.client.delete(f"/api/deadlines/coordinator/{saved['id']}").status_code, 404)

    def test_delete_scoped_policy_restores_default_without_changing_membership(self):
        default = self.create_policy(closes_at=NOW.isoformat())
        period = self.client.post('/api/deadlines/coordinator/periods', json={'semester': 'S1', 'cohort': 'A'}).json()
        scoped = self.create_policy(academic_period_id=period['id'])
        assigned = self.client.put('/api/deadlines/coordinator/period-memberships', json={
            'user_ids': [self.student_id], 'academic_period_id': period['id'],
        })
        self.assertEqual(assigned.status_code, 200)
        self.assertEqual(self.report_write().status_code, 200)
        self.actor_id = self.coordinator_id
        self.assertEqual(self.client.delete(f"/api/deadlines/coordinator/{scoped['id']}").status_code, 204)
        self.assertEqual(self.report_write().status_code, 409)
        policy = self.client.get('/api/deadlines/policies/me').json()['final_report']
        self.assertEqual(policy['deadline_id'], default['id'])
        with self.Session() as db:
            self.assertEqual(db.get(AcademicPeriodMembership, self.student_id).academic_period_id, period['id'])

    def test_delete_ranking_policy_preserves_saved_decision_and_allocation_lock(self):
        self.enable_rankings()
        saved = self.create_policy('student_ranking')
        self.assertEqual(self.ranking_write().status_code, 200)
        self.start_review(saved['id'])
        self.actor_id = self.lecturer_id
        approved = self.client.post(f'/api/applications/lecturer/titles/{self.title_id}/allocations/{self.student_id}')
        self.assertEqual(approved.status_code, 201, approved.text)
        self.actor_id = self.coordinator_id
        self.assertEqual(self.client.delete(f"/api/deadlines/coordinator/{saved['id']}").status_code, 204)
        self.assertEqual(self.ranking_write().status_code, 409)
        self.assertEqual(self.ranking_write(withdraw=True).status_code, 409)
        with self.Session() as db:
            self.assertEqual(db.query(StudentProjectAllocation).count(), 1)
            self.assertEqual(db.query(StudentFypRanking).one().review_status, 'Approved')
            self.assertIsNotNone(db.get(DeadlineScopeState, 0).ranking_locked_at)

    def test_startup_adds_no_deadlines_and_leaves_every_activity_open(self):
        self.enable_rankings()
        ensure_deadline_policy_schema(self.engine)
        with self.Session() as db:
            seed_demo_users(db)
            self.assertEqual(db.query(DeadlineEvent).count(), 0)
            for activity, user_id in (
                ('student_profile', self.student_id), ('student_ranking', self.student_id),
                ('student_own_title_submission', self.student_id), ('lecturer_title_submission', self.lecturer_id),
            ):
                with self.subTest(activity=activity):
                    self.assertTrue(activity_state(db, activity, user_id, NOW)['can_submit'])
        self.assertEqual(self.client.get('/api/deadlines/coordinator').json(), [])

    def test_deleted_deadlines_stay_deleted_after_a_restart(self):
        saved = self.create_policy('student_ranking')
        self.assertEqual(self.client.delete(f"/api/deadlines/coordinator/{saved['id']}").status_code, 204)
        ensure_deadline_policy_schema(self.engine)
        with self.Session() as db:
            self.assertEqual(db.query(DeadlineEvent).count(), 0)

    def test_open_and_close_boundaries_control_all_academic_stages(self):
        for kind in ('monitoring', 'viva', 'final_report'):
            saved = self.create_policy(kind, opens_at=(NOW + timedelta(hours=1)).isoformat(),
                                       closes_at=(NOW + timedelta(hours=2)).isoformat())
            self.assertEqual(saved['status'], 'Not open yet')
            self.assertNotIn('due_at', saved)
            self.assertNotIn('late_policy', saved)
            self.assertEqual(self.report_write(kind).status_code, 409)
            self.actor_id = self.coordinator_id
            payload = self.policy_payload(kind, opens_at=NOW.isoformat(), closes_at=(NOW + timedelta(hours=1)).isoformat())
            self.assertEqual(self.client.put(f"/api/deadlines/coordinator/{saved['id']}", json=payload).status_code, 200)
            self.assertEqual(self.report_write(kind).status_code, 200)
            with self.Session() as db:
                event = db.get(DeadlineEvent, saved['id'])
                # Retired stored fields must not change the window or produce a late phase.
                event.due_at = NOW + timedelta(minutes=1)
                event.late_policy = 'strict' if kind == 'monitoring' else 'allow_late'
                db.commit()
                self.assertEqual(window_state(event, NOW - timedelta(seconds=1))['status'], 'Not open yet')
                self.assertEqual(window_state(event, NOW)['status'], 'Open')
                self.assertEqual(window_state(event, NOW + timedelta(minutes=1))['status'], 'Open')
                self.assertEqual(window_state(event, NOW + timedelta(hours=1))['status'], 'Closed')
            with patch('app.services.deadline_policy.utc_now', return_value=NOW + timedelta(minutes=1)):
                self.assertEqual(self.report_write(kind).status_code, 200)
                state = self.client.get('/api/academic-project/student/submissions').json()['policies'][kind]
                self.assertEqual(state['status'], 'Open')
                self.assertNotIn('due_at', state)
                self.assertNotIn('late_policy', state)
            with patch('app.services.deadline_policy.utc_now', return_value=NOW + timedelta(hours=1)):
                self.assertEqual(self.report_write(kind).status_code, 409)

    def test_cleared_calendar_time_is_not_restored_from_retired_due(self):
        with self.Session() as db:
            event = DeadlineEvent(title='Legacy calendar reminder', activity_id='general', due_at=NOW)
            db.add(event); db.commit(); event_id = event.id
        ensure_deadline_policy_schema(self.engine)
        response = self.client.put(f'/api/deadlines/coordinator/{event_id}', json={
            'title': 'Calendar reminder without a time', 'activity_id': 'general', 'closes_at': None,
        })
        self.assertEqual(response.status_code, 200, response.text)
        self.assertIsNone(response.json()['closes_at'])
        ensure_deadline_policy_schema(self.engine)
        with self.Session() as db:
            self.assertIsNone(db.get(DeadlineEvent, event_id).closes_at)
            self.assertIsNone(db.get(DeadlineEvent, event_id).due_at)

    def test_ranking_requires_withdrawal_before_resubmission_and_respects_cutoffs(self):
        self.enable_rankings()
        saved = self.create_policy('student_ranking', title='Choices with no keyword')
        initial = self.ranking_write()
        self.assertEqual(initial.status_code, 200, initial.text)
        blocked = self.ranking_write()
        self.assertEqual(blocked.status_code, 409, blocked.text)
        self.assertIn('Withdraw your submitted preference list', blocked.json()['detail'])
        status = self.client.get('/api/deadlines/policies/me').json()['student_ranking']
        self.assertTrue(status['has_submission'])
        self.assertTrue(status['can_submit'])
        self.actor_id = self.coordinator_id
        payload = self.policy_payload('student_ranking', title='Renamed again', closes_at=NOW.isoformat())
        self.assertEqual(self.client.put(f"/api/deadlines/coordinator/{saved['id']}", json=payload).status_code, 200)
        self.assertEqual(self.ranking_write().status_code, 409)
        self.assertEqual(self.ranking_write(withdraw=True).status_code, 409)
        self.assertEqual(len(self.client.get('/api/applications/student/rankings').json()), 1)
        self.actor_id = self.coordinator_id
        self.client.put(f"/api/deadlines/coordinator/{saved['id']}", json=self.policy_payload('student_ranking'))
        withdrawn = self.ranking_write(withdraw=True)
        self.assertEqual(withdrawn.status_code, 200, withdrawn.text)
        self.assertEqual(withdrawn.json()['deleted_count'], 1)
        self.assertEqual([row['fyp_title_id'] for row in withdrawn.json()['rankings']], [self.title_id])
        self.assertFalse(self.client.get('/api/deadlines/policies/me').json()['student_ranking']['has_submission'])
        self.assertEqual(self.ranking_write().status_code, 200)

    def test_general_ranking_named_event_never_blocks(self):
        self.enable_rankings()
        self.actor_id = self.coordinator_id
        response = self.client.post('/api/deadlines/coordinator', json={'title': 'Custom ranking workshop', 'deadline_date': '2020-01-01'})
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()['status'], 'Informational')
        self.assertEqual(self.ranking_write().status_code, 200)

    def test_scoped_policy_applies_only_to_assigned_users_and_overrides_default(self):
        global_event = self.create_policy(closes_at=NOW.isoformat())
        self.assertEqual(self.report_write().status_code, 409)
        self.actor_id = self.coordinator_id
        period = self.client.post('/api/deadlines/coordinator/periods', json={'semester': '2026/27 S1', 'cohort': 'Intake A'}).json()
        scoped = self.create_policy(academic_period_id=period['id'])
        self.assertEqual(self.report_write().status_code, 409)
        self.actor_id = self.coordinator_id
        assigned = self.client.put('/api/deadlines/coordinator/period-memberships', json={'user_ids': [self.student_id], 'academic_period_id': period['id']})
        self.assertEqual(assigned.status_code, 200)
        self.assertEqual(self.report_write().status_code, 200)
        visible = self.client.get('/api/deadlines/student').json()
        self.assertIn(scoped['id'], [event['id'] for event in visible])
        self.assertNotIn(global_event['id'], [event['id'] for event in visible])
        self.assertEqual(visible[0]['submission_status'], 'Submitted')

    def test_ranking_locks_at_saved_cutoff_without_a_manual_action(self):
        self.enable_rankings()
        saved = self.create_policy('student_ranking')
        self.assertEqual(self.ranking_write().status_code, 200)
        before = self.client.get('/api/applications/student/rankings').json()
        with patch('app.services.deadline_policy.utc_now', return_value=NOW + timedelta(hours=1)):
            state = self.client.get('/api/deadlines/policies/me').json()['student_ranking']
            self.assertEqual(state['status'], 'Closed')
            self.assertFalse(state['can_submit'])
            self.assertFalse(state['allocation_locked'])
            self.assertEqual(self.ranking_write().status_code, 409)
            self.assertEqual(self.ranking_write(withdraw=True).status_code, 409)
            self.assertEqual(self.client.get('/api/applications/student/rankings').json(), before)
        with self.Session() as db:
            self.assertIsNone(db.get(DeadlineScopeState, 0).ranking_locked_at)
            self.assertEqual(db.get(DeadlineEvent, saved['id']).activity_id, 'student_ranking')

    def test_automatic_analysis_and_explicit_suggestions_do_not_lock_preferences(self):
        self.enable_rankings()
        self.create_policy('student_ranking')
        self.assertEqual(self.ranking_write().status_code, 200)
        self.actor_id = self.lecturer_id
        with patch('app.routers.application.generate_allocation', return_value={'allocations': [], 'candidate_scores': []}):
            response = self.client.get(f'/api/applications/lecturer/titles/{self.title_id}/applicants')
            self.assertEqual(response.status_code, 200, response.text)
        with patch('app.routers.allocation.generate_allocation', return_value={'allocations': []}):
            self.assertEqual(self.client.post('/api/allocation/lecturer/generate').status_code, 200)
        with self.Session() as db:
            self.assertIsNone(db.get(DeadlineScopeState, 0).ranking_locked_at)
        self.assertEqual(self.ranking_write().status_code, 200)
        self.assertEqual(self.ranking_write(withdraw=True).status_code, 200)

    def test_old_manual_locks_without_decisions_follow_the_saved_deadline(self):
        self.enable_rankings()
        saved = self.create_policy('student_ranking')
        period = self.client.post('/api/deadlines/coordinator/periods', json={'semester': '2026/27 S1', 'cohort': 'A'}).json()
        for scope in (0, period['id']):
            with self.subTest(scope=scope):
                self.actor_id = self.coordinator_id
                assigned = self.client.put('/api/deadlines/coordinator/period-memberships', json={
                    'user_ids': [self.student_id], 'academic_period_id': scope or None,
                })
                self.assertEqual(assigned.status_code, 200, assigned.text)
                with self.Session() as db:
                    marker = db.get(DeadlineScopeState, scope)
                    if marker is None:
                        marker = DeadlineScopeState(scope_id=scope, revision=0)
                        db.add(marker)
                    marker.ranking_locked_at = NOW
                    db.commit()
                self.assertEqual(self.ranking_write().status_code, 200)
                state = self.client.get('/api/deadlines/policies/me').json()['student_ranking']
                self.assertEqual(state['status'], 'Open')
                self.assertFalse(state['allocation_locked'])
                self.assertEqual(self.ranking_write().status_code, 200)
                self.assertEqual(self.ranking_write(withdraw=True).status_code, 200)
        self.actor_id = self.coordinator_id
        self.client.put(f"/api/deadlines/coordinator/{saved['id']}", json=self.policy_payload('student_ranking', closes_at=NOW.isoformat()))
        self.assertEqual(self.ranking_write().status_code, 409)
        self.actor_id = self.coordinator_id
        self.client.put(f"/api/deadlines/coordinator/{saved['id']}", json=self.policy_payload('student_ranking'))
        self.assertEqual(self.ranking_write().status_code, 200)

    def test_decisions_wait_for_the_review_schedule_so_classmates_can_still_rank(self):
        self.enable_rankings()
        with self.Session() as db:
            classmate = User(first_name='Class', last_name='Mate', email='mate@example.test', password_hash='test', role=UserRole.student)
            db.add(classmate)
            db.flush()
            classmate_id = classmate.id
            db.add(StudentProfile(user_id=classmate_id, full_name='Class Mate', matric_number='U002',
                                  programme='Software Engineering', cgpa=3.5, email='mate@example.test',
                                  tools_proficiency='Python', technical_skills='Python', completed_courses='Programming',
                                  project_experience='No prior project, internship, or research experience'))
            db.commit()

        def classmate_ranks():
            self.actor_id = classmate_id
            self.client.delete('/api/applications/student/rankings')  # A saved list must be withdrawn before it is sent again.
            return self.client.post('/api/applications/student/rankings', json={'ranked_title_ids': [self.title_id]})

        def decide(path):
            self.actor_id = self.lecturer_id
            return self.client.post(f'/api/applications/lecturer/titles/{self.title_id}/{path}')

        approve, reject = f'allocations/{self.student_id}', f'applicants/{self.student_id}/reject'
        self.assertEqual(self.ranking_write().status_code, 200)
        for missing in ('review', 'student ranking'):
            for path in (approve, reject):
                with self.subTest(missing=missing, path=path):
                    refused = decide(path)
                    self.assertEqual(refused.status_code, 409)
                    self.assertIn(f'The coordinator must set the Round 1 {missing} deadline first.', refused.json()['detail'])
                    self.assertEqual(classmate_ranks().status_code, 200)
            if missing == 'review':
                review = self.create_policy('lecturer_ranking_review')
        with self.Session() as db:
            self.assertIsNone(db.get(DeadlineScopeState, 0).ranking_locked_at)
        self.actor_id = self.coordinator_id
        self.assertEqual(self.client.delete(f"/api/deadlines/coordinator/{review['id']}").status_code, 204)
        self.start_review(self.create_policy('student_ranking')['id'])
        self.assertEqual(decide(approve).status_code, 201)
        with self.Session() as db:
            self.assertIsNotNone(db.get(DeadlineScopeState, 0).ranking_locked_at)
        self.assertEqual(classmate_ranks().status_code, 409)

    def assert_ranked_decision_keeps_rankings_locked(self, approve):
        self.enable_rankings()
        saved = self.create_policy('student_ranking')
        self.assertEqual(self.ranking_write().status_code, 200)
        review = self.start_review(saved['id'])
        self.actor_id = self.lecturer_id
        path = f'/api/applications/lecturer/titles/{self.title_id}'
        path += f'/allocations/{self.student_id}' if approve else f'/applicants/{self.student_id}/reject'
        decision = self.client.post(path)
        self.assertEqual(decision.status_code, 201 if approve else 200, decision.text)
        self.actor_id = self.coordinator_id
        # Ranking cannot be extended past the start of a saved review window.
        self.assertEqual(self.client.delete(f"/api/deadlines/coordinator/{review['id']}").status_code, 204)
        extended = self.client.put(f"/api/deadlines/coordinator/{saved['id']}", json=self.policy_payload('student_ranking',
            closes_at=(NOW + timedelta(days=2)).isoformat()))
        self.assertEqual(extended.status_code, 200, extended.text)
        self.assertTrue(extended.json()['allocation_locked'])
        self.assertEqual(extended.json()['status'], 'Closed')
        self.assertEqual(self.ranking_write().status_code, 409)
        self.assertEqual(self.ranking_write(withdraw=True).status_code, 409)
        with self.Session() as db:
            self.assertIsNotNone(db.get(DeadlineScopeState, 0).ranking_locked_at)
            ranking = db.query(StudentFypRanking).filter_by(student_id=self.student_id).one()
            self.assertEqual(ranking.review_status, 'Approved' if approve else 'Rejected')
            self.assertIsNotNone(ranking.reviewed_at)
            self.assertEqual(db.query(StudentProjectAllocation).count(), 1 if approve else 0)

    def test_saved_approval_keeps_rankings_locked_when_deadline_is_extended(self):
        self.assert_ranked_decision_keeps_rankings_locked(approve=True)

    def test_saved_rejection_keeps_rankings_locked_when_deadline_is_extended(self):
        self.assert_ranked_decision_keeps_rankings_locked(approve=False)

    def test_existing_ranked_allocations_keep_their_workflow_lock(self):
        self.create_policy('student_ranking')
        with self.Session() as db:
            db.get(DeadlineScopeState, 0).ranking_locked_at = NOW
            db.commit()
        for active in (True, False):
            with self.subTest(active=active):
                with self.Session() as db:
                    allocation = db.query(StudentProjectAllocation).one()
                    allocation.is_active = active
                    db.commit()
                self.assertEqual(self.ranking_write().status_code, 409)
                self.assertEqual(self.ranking_write(withdraw=True).status_code, 409)
                state = self.client.get('/api/deadlines/policies/me').json()['student_ranking']
                self.assertTrue(state['allocation_locked'])
                with self.Session() as db:
                    self.assertEqual(db.query(StudentProjectAllocation).count(), 1)
                    self.assertEqual(db.query(StudentProjectAllocation).one().is_active, active)

    def test_saved_decision_locks_only_the_affected_period(self):
        self.enable_rankings()
        with self.Session() as db:
            periods = [AcademicPeriod(semester='2026/27 S1', cohort=name, period_key=name) for name in ('A', 'B')]
            other = User(first_name='Other', last_name='Student', email='other@example.test', password_hash='test', role=UserRole.student)
            db.add_all([*periods, other]); db.flush()
            period_a, period_b = [period.id for period in periods]
            db.add_all([AcademicPeriodMembership(user_id=self.student_id, academic_period_id=period_b),
                        AcademicPeriodMembership(user_id=other.id, academic_period_id=period_a),
                        StudentFypRanking(student_id=other.id, fyp_title_id=self.title_id, rank_position=1, review_status='Rejected', reviewed_at=NOW),
                        DeadlineScopeState(scope_id=period_a, ranking_locked_at=NOW)])
            # Simulate the removed global manual button, alongside a real scoped decision.
            db.get(DeadlineScopeState, 0).ranking_locked_at = NOW
            db.commit()
        self.create_policy('student_ranking')
        scoped_a = self.create_policy('student_ranking', academic_period_id=period_a)
        scoped_b = self.create_policy('student_ranking', academic_period_id=period_b)
        self.assertTrue(scoped_a['allocation_locked'])
        self.assertFalse(scoped_b['allocation_locked'])
        self.assertEqual(self.ranking_write().status_code, 200)
        self.assertEqual(self.ranking_write(withdraw=True).status_code, 200)

    def test_manual_lock_and_reopen_endpoints_are_removed(self):
        saved = self.create_policy('student_ranking')
        for action in ('start-allocation', 'reopen-rankings'):
            response = self.client.post(f"/api/deadlines/coordinator/{saved['id']}/{action}")
            self.assertEqual(response.status_code, 404, response.text)

    def test_closed_title_policy_allows_drafts_but_rejects_submission_and_pending_withdrawal(self):
        self.create_policy('lecturer_title_submission', closes_at=NOW.isoformat())
        self.actor_id = self.lecturer_id
        draft = self.client.post('/api/fyp-titles/lecturer', json={'title': 'Editable draft', 'submit': False})
        self.assertEqual(draft.status_code, 200, draft.text)
        draft_id = draft.json()['id']
        self.assertEqual(self.client.put(f'/api/fyp-titles/lecturer/{draft_id}', json={'title': 'Saved after cutoff'}).status_code, 200)
        self.assertEqual(self.client.put(f'/api/fyp-titles/lecturer/{draft_id}', json={'submit': True}).status_code, 409)
        valid_title = {'title': 'Blocked', 'submit': True, 'required_skills': 'Python', 'preferred_skills': 'React',
                       'potential_collaborator': 'Faculty', 'tools': 'Git', 'prerequisite_courses': 'Databases',
                       'description': 'Build a scheduling system.', 'expected_outcome': 'A working prototype.'}
        self.assertEqual(self.client.post('/api/fyp-titles/lecturer', json=valid_title).status_code, 409)
        self.assertEqual(self.client.delete(f'/api/fyp-titles/lecturer/{draft_id}').status_code, 200)
        with self.Session() as db:
            pending = FypTitle(lecturer_user_id=self.lecturer_id, title='Already submitted', status=FypTitleStatus.pending)
            db.add(pending); db.commit(); pending_id = pending.id
        self.assertEqual(self.client.delete(f'/api/fyp-titles/lecturer/{pending_id}').status_code, 409)
        self.assertEqual(self.client.patch(f'/api/fyp-titles/lecturer/{pending_id}/return-to-draft').status_code, 409)
        with self.Session() as db:
            self.assertEqual(db.get(FypTitle, pending_id).status, FypTitleStatus.pending)

    def test_validation_duplicate_policies_and_coordinator_authorization(self):
        saved = self.create_policy()
        self.assertEqual(self.client.post('/api/deadlines/coordinator', json=self.policy_payload()).status_code, 409)
        for changes in (
            {'opens_at': '2026-10-01T12:00:00'}, {'closes_at': '2026-10-02T12:00:00'},
            {'opens_at': NOW.isoformat(), 'closes_at': NOW.isoformat()},
            {'closes_at': (NOW - timedelta(days=2)).isoformat()},
            {'activity_id': 'invented'}, {'opens_at': None}, {'closes_at': None},
            {'due_at': NOW.isoformat()}, {'late_policy': 'allow_late'},
        ):
            self.assertEqual(self.client.put(f"/api/deadlines/coordinator/{saved['id']}", json=self.policy_payload(**changes)).status_code, 422)
        self.actor_id = self.student_id
        self.assertEqual(self.client.get('/api/deadlines/coordinator').status_code, 403)
        self.assertEqual(self.client.post('/api/deadlines/coordinator', json=self.policy_payload()).status_code, 403)
        self.assertEqual(self.client.put('/api/deadlines/coordinator/period-memberships', json={'user_ids': [self.student_id]}).status_code, 403)



class DeadlineMigrationTest(unittest.TestCase):
    def test_existing_dates_and_custom_events_are_preserved_idempotently(self):
        engine = create_engine('sqlite:///:memory:')
        # Simulate a real date-only installation before the new model was introduced.
        with engine.begin() as connection:
            connection.execute(text('CREATE TABLE users (id INTEGER PRIMARY KEY)'))
            connection.execute(text('CREATE TABLE deadline_events (id INTEGER PRIMARY KEY, title VARCHAR(255) NOT NULL, deadline_date DATE, created_by_user_id INTEGER, created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL)'))
            for event_id, title in enumerate(('Student Ranking Deadline', 'Lecturer Title Submission', 'Custom ranking workshop'), 1):
                connection.execute(text("INSERT INTO deadline_events VALUES (:id, :title, '2026-05-31', NULL, '2026-01-01', '2026-01-01')"), {'id': event_id, 'title': title})
        Base.metadata.create_all(engine)
        ensure_deadline_policy_schema(engine)
        ensure_deadline_policy_schema(engine)
        with sessionmaker(bind=engine)() as db:
            ranking = db.get(DeadlineEvent, 1)
            self.assertEqual(ranking.deadline_date, date(2026, 5, 31))
            self.assertEqual(ranking.activity_id, 'student_ranking')
            self.assertIsNone(ranking.project_phase)
            self.assertEqual(ranking.closes_at, datetime(2026, 5, 31, 16, 0))
            self.assertEqual(db.get(DeadlineEvent, 3).activity_id, 'general')
            self.assertIsNone(db.get(DeadlineEvent, 3).policy_key)
            self.assertEqual(db.query(DeadlineEvent).count(), 3)
        engine.dispose()

    def test_existing_final_cutoffs_are_preserved_and_due_only_events_are_converted(self):
        engine = create_engine('sqlite:///:memory:')
        Base.metadata.create_all(engine)
        with sessionmaker(bind=engine)() as db:
            db.add_all([
                DeadlineEvent(title='Report with an old late period', activity_id='final_report', policy_key='final_report:0',
                    opens_at=NOW - timedelta(days=1), due_at=NOW - timedelta(hours=1), closes_at=NOW + timedelta(hours=1),
                    late_policy='allow_late', deadline_date=date(2026, 10, 2)),
                DeadlineEvent(title='Ranking cutoff', activity_id='student_ranking', policy_key='student_ranking:0',
                    opens_at=NOW - timedelta(days=1), due_at=NOW + timedelta(hours=1), closes_at=NOW + timedelta(hours=1),
                    deadline_date=date(2026, 10, 2)),
                DeadlineEvent(title='Calendar with a due time only', activity_id='general', due_at=NOW,
                    deadline_date=date(2026, 10, 2)),
                DeadlineEvent(title='Untimed custom calendar event', activity_id='general', deadline_date=date(2026, 10, 2)),
            ])
            db.commit()
        ensure_deadline_policy_schema(engine)
        ensure_deadline_policy_schema(engine)
        with sessionmaker(bind=engine)() as db:
            events = db.query(DeadlineEvent).order_by(DeadlineEvent.id).all()
            for event in events[:2]:
                self.assertEqual(event.closes_at, (NOW + timedelta(hours=1)).replace(tzinfo=None))
                self.assertEqual(window_state(event, NOW)['status'], 'Open')
                self.assertEqual(window_state(event, NOW + timedelta(hours=1))['status'], 'Closed')
            self.assertEqual(events[2].closes_at, NOW.replace(tzinfo=None))
            self.assertEqual(window_state(events[2], NOW)['status'], 'Informational')
            self.assertIsNone(events[3].closes_at)
            self.assertEqual(events[3].activity_id, 'general')
            self.assertEqual([event.deadline_date for event in events], [date(2026, 10, 2)] * 4)
        engine.dispose()


if __name__ == '__main__':
    unittest.main()
