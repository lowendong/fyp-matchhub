from app.models.fyp_title import FypTitle
from app.models.user import User, UserRole
from app.models.student_profile import StudentProfile, StudentDocument
from app.models.application import StudentFypRanking, StudentOwnProposal
from app.models.template_file import TemplateFile
from app.models.announcement import Announcement
from app.models.deadline_event import DeadlineEvent
from app.models.message import ChatMessage, Conversation, ConversationParticipant, MessageAttachment
from app.models.panel_assignment import (
    PanelAllocationRun,
    PanelAssignment,
    PanelAssignmentRevision,
    PanelConflict,
    PanelLecturerSetting,
    StudentProjectAllocation,
)
from app.models.academic_submission import AcademicProjectEvaluation, AcademicProjectSubmission

__all__ = [
    "User",
    "UserRole",
    "StudentProfile",
    "StudentDocument",
    "TemplateFile",
    "Announcement",
    "DeadlineEvent",
    "Conversation",
    "ConversationParticipant",
    "ChatMessage",
    "MessageAttachment",
    "StudentProjectAllocation",
    "PanelLecturerSetting",
    "PanelAllocationRun",
    "PanelAssignment",
    "PanelAssignmentRevision",
    "PanelConflict",
    "AcademicProjectSubmission",
    "AcademicProjectEvaluation",
]
