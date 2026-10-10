"""Application result wording and compatibility with saved standard messages."""

EXPIRED_DECISION_REASON = "No decision submitted by supervisor before deadline."
CONFIRMED_ALLOCATION_REASON = "Assignment confirmed."
ASSIGNED_ELSEWHERE_REASON = "Another title has been assigned."

LEGACY_DECISION_MESSAGES = {
    "Approved by lecturer after reviewing project scope and similarity matches.": "Approved by lecturer.",
    "Awaiting lecturer decision.": "Awaiting decision.",
    "Approved by supervising lecturer.": "Approved by supervisor.",
    "Rejected by supervising lecturer.": "Rejected by supervisor.",
    "Assignment removed by supervising lecturer.": "Approval removed by supervisor.",
    "Decision deadline passed without a lecturer decision.": EXPIRED_DECISION_REASON,
    "Another application was approved and a FYP title has been assigned.": ASSIGNED_ELSEWHERE_REASON,
    "Approved through the existing confirmed FYP project allocation.": CONFIRMED_ALLOCATION_REASON,
    "Withdrawn by student. The proposal can be revised and resubmitted while submissions are open.":
        "Proposal withdrawn.",
    "Proposal withdrawn. Resubmit while applications are open.": "Proposal withdrawn.",
    "Application rejected by lecturer.": "Application rejected by supervisor.",
}


def decision_message(message):
    """Display current standard wording without rewriting history or custom feedback."""
    return LEGACY_DECISION_MESSAGES.get(message, message)


def decision_reason_variants(message):
    """Recognize both old and current automatic decisions in workflow queries."""
    return (message, *(old for old, current in LEGACY_DECISION_MESSAGES.items() if current == message))
