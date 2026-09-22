import hashlib
import math
import secrets
from collections import Counter, defaultdict, deque
from datetime import datetime, timezone
from types import SimpleNamespace

from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.models.application import StudentFypRanking, StudentOwnProposal
from app.models.fyp_title import FypTitle
from app.models.lecturer_profile import LecturerProfile
from app.models.panel_assignment import (
    PanelAllocationRun,
    PanelAssignment,
    PanelAssignmentRevision,
    PanelConflict,
    PanelLecturerSetting,
    StudentProjectAllocation,
)
from app.models.student_profile import StudentProfile
from app.models.user import User, UserRole
from app.services.collaborator_tracking import ensure_collaborator_assignment_for_allocation
from app.services.topic_similarity import TopicReviewError, assert_allocation_allowed, lock_topic_registry


DEFAULT_MAX_PANEL_LOAD = 6


class PanelAllocationError(ValueError):
    pass


def utc_now():
    return datetime.now(timezone.utc)


def role_value(user: User) -> str:
    return user.role.value if hasattr(user.role, "value") else str(user.role)


def user_display_name(user: User | None, profile=None) -> str:
    profile_name = str(getattr(profile, "full_name", "") or "").strip()
    if profile_name:
        return profile_name
    if not user:
        return "Unknown user"
    name = f"{user.first_name or ''} {user.last_name or ''}".strip()
    return name or user.email


def department_to_area(value: str | None) -> str:
    normalized = str(value or "").lower()
    if "artificial" in normalized or "machine learning" in normalized:
        return "Artificial Intelligence"
    if "multimedia" in normalized:
        return "Multimedia"
    if "information" in normalized:
        return "Information System"
    if "network" in normalized or "computer system" in normalized:
        return "Computer System & Network"
    if "decision" in normalized or "data" in normalized:
        return "Decision Support"
    return "Software Engineering"


def create_ranked_project_allocation(
    db: Session,
    student: User,
    fyp_title: FypTitle,
    rank_position: int,
) -> StudentProjectAllocation:
    lock_topic_registry(db)
    existing = (
        db.query(StudentProjectAllocation)
        .filter(
            StudentProjectAllocation.student_user_id == student.id,
            StudentProjectAllocation.is_active.is_(True),
        )
        .first()
    )
    if existing:
        if existing.fyp_title_id == fyp_title.id:
            return existing
        raise PanelAllocationError(
            "This student already has a confirmed FYP project allocation."
        )

    allocated_count = (
        db.query(StudentProjectAllocation)
        .filter(
            StudentProjectAllocation.fyp_title_id == fyp_title.id,
            StudentProjectAllocation.is_active.is_(True),
        )
        .count()
    )
    quota = max(1, min(6, int(fyp_title.quota or 1)))
    if allocated_count >= quota:
        raise PanelAllocationError("This project has reached its student quota.")
    try:
        assert_allocation_allowed(db, "lecturer", fyp_title.id)
    except TopicReviewError as exc:
        raise PanelAllocationError(str(exc)) from exc

    lecturer_profile = (
        db.query(LecturerProfile)
        .filter(LecturerProfile.user_id == fyp_title.lecturer_user_id)
        .first()
    )
    allocation = StudentProjectAllocation(
        student_user_id=student.id,
        source_type="ranked_title",
        fyp_title_id=fyp_title.id,
        own_proposal_id=None,
        supervisor_user_id=fyp_title.lecturer_user_id,
        project_title=fyp_title.title,
        project_area=department_to_area(
            lecturer_profile.department if lecturer_profile else None
        ),
        selected_rank=rank_position,
        source_reference=f"Ranked title · Choice {rank_position} allocated",
        is_active=True,
    )
    db.add(allocation)
    db.flush()
    ensure_collaborator_assignment_for_allocation(db, allocation)

    fyp_title.allocated_count = allocated_count + 1
    return allocation


def create_own_proposal_project_allocation(
    db: Session,
    proposal: StudentOwnProposal,
) -> StudentProjectAllocation:
    lock_topic_registry(db)
    existing = (
        db.query(StudentProjectAllocation)
        .filter(
            StudentProjectAllocation.student_user_id == proposal.student_id,
            StudentProjectAllocation.is_active.is_(True),
        )
        .first()
    )
    if existing:
        if existing.own_proposal_id == proposal.id:
            return existing
        raise PanelAllocationError(
            "This student already has a confirmed FYP project allocation."
        )

    try:
        assert_allocation_allowed(db, "student", proposal.id)
    except TopicReviewError as exc:
        raise PanelAllocationError(str(exc)) from exc
    allocation = StudentProjectAllocation(
        student_user_id=proposal.student_id,
        source_type="own_proposal",
        fyp_title_id=None,
        own_proposal_id=proposal.id,
        supervisor_user_id=proposal.lecturer_user_id,
        project_title=proposal.title,
        project_area=proposal.area,
        selected_rank=None,
        source_reference="Own title · supervisor accepted",
        is_active=True,
    )
    db.add(allocation)
    db.flush()
    ensure_collaborator_assignment_for_allocation(db, allocation)
    return allocation


def sync_existing_approved_own_proposals(db: Session) -> int:
    approved = (
        db.query(StudentOwnProposal)
        .filter(StudentOwnProposal.status == "Approved")
        .order_by(StudentOwnProposal.reviewed_at.asc(), StudentOwnProposal.id.asc())
        .all()
    )
    proposals_by_student: dict[int, list[StudentOwnProposal]] = defaultdict(list)
    for proposal in approved:
        proposals_by_student[proposal.student_id].append(proposal)

    duplicate_students = [
        student_id
        for student_id, proposals in proposals_by_student.items()
        if len(proposals) > 1
    ]
    if duplicate_students:
        raise PanelAllocationError(
            "Some students have more than one approved own-title proposal. "
            "Resolve those approvals before generating panels."
        )

    created = 0
    for proposal in approved:
        existing = (
            db.query(StudentProjectAllocation)
            .filter(
                StudentProjectAllocation.student_user_id == proposal.student_id,
                StudentProjectAllocation.is_active.is_(True),
            )
            .first()
        )
        if not existing:
            create_own_proposal_project_allocation(db, proposal)
            created += 1
    return created


def ensure_lecturer_settings(db: Session) -> list[dict]:
    lecturers = (
        db.query(User)
        .filter(User.role == UserRole.lecturer, User.is_active.is_(True))
        .order_by(User.id.asc())
        .all()
    )
    lecturer_ids = [lecturer.id for lecturer in lecturers]
    profile_map = {
        profile.user_id: profile
        for profile in db.query(LecturerProfile)
        .filter(LecturerProfile.user_id.in_(lecturer_ids))
        .all()
    } if lecturer_ids else {}
    setting_map = {
        setting.lecturer_user_id: setting
        for setting in db.query(PanelLecturerSetting)
        .filter(PanelLecturerSetting.lecturer_user_id.in_(lecturer_ids))
        .all()
    } if lecturer_ids else {}

    result = []
    for lecturer in lecturers:
        setting = setting_map.get(lecturer.id)
        if not setting:
            setting = PanelLecturerSetting(
                lecturer_user_id=lecturer.id,
                is_available=True,
                max_panel_load=DEFAULT_MAX_PANEL_LOAD,
            )
            db.add(setting)
            db.flush()
        profile = profile_map.get(lecturer.id)
        department = (
            profile.department
            if profile and profile.department
            else "Department of Software Engineering"
        )
        result.append({
            "user_id": lecturer.id,
            "name": user_display_name(lecturer, profile),
            "department": department,
            "area": department_to_area(department),
            "expertise": profile.expertise_research_area if profile else None,
            "is_available": bool(setting.is_available),
            "max_panel_load": int(setting.max_panel_load),
        })
    return result


def stable_random_cost(project_id: int, lecturer_id: int, seed: int, round_no: int) -> int:
    digest = hashlib.sha256(
        f"{project_id}:{lecturer_id}:{seed}:{round_no}".encode("utf-8")
    ).digest()
    return int.from_bytes(digest[:4], "big") % 50


def expertise_cost(project_area: str | None, lecturer: dict) -> int:
    project_field = department_to_area(project_area)
    lecturer_field = lecturer["area"]
    if project_field == lecturer_field:
        return 0

    project_tokens = {
        token
        for token in project_field.lower().replace("&", " ").split()
        if len(token) > 3
    }
    lecturer_text = (
        f"{lecturer.get('department') or ''} {lecturer.get('expertise') or ''}"
    ).lower()
    if any(token in lecturer_text for token in project_tokens):
        return 60
    return 180


class FlowEdge:
    def __init__(self, to: int, reverse: int, capacity: int, cost: int):
        self.to = to
        self.reverse = reverse
        self.capacity = capacity
        self.cost = cost


def add_flow_edge(graph: list[list[FlowEdge]], start: int, end: int, capacity: int, cost: int):
    forward = FlowEdge(end, len(graph[end]), capacity, cost)
    reverse = FlowEdge(start, len(graph[start]), 0, -cost)
    graph[start].append(forward)
    graph[end].append(reverse)
    return forward


def min_cost_flow(graph: list[list[FlowEdge]], source: int, sink: int, target_flow: int):
    total_flow = 0
    total_cost = 0
    node_count = len(graph)

    while total_flow < target_flow:
        distance = [math.inf] * node_count
        previous_node = [-1] * node_count
        previous_edge = [-1] * node_count
        in_queue = [False] * node_count
        distance[source] = 0
        queue = deque([source])
        in_queue[source] = True

        while queue:
            node = queue.popleft()
            in_queue[node] = False
            for edge_index, edge in enumerate(graph[node]):
                if edge.capacity <= 0:
                    continue
                next_distance = distance[node] + edge.cost
                if next_distance >= distance[edge.to]:
                    continue
                distance[edge.to] = next_distance
                previous_node[edge.to] = node
                previous_edge[edge.to] = edge_index
                if not in_queue[edge.to]:
                    queue.append(edge.to)
                    in_queue[edge.to] = True

        if math.isinf(distance[sink]):
            break

        node = sink
        while node != source:
            parent = previous_node[node]
            edge = graph[parent][previous_edge[node]]
            edge.capacity -= 1
            graph[node][edge.reverse].capacity += 1
            node = parent

        total_flow += 1
        total_cost += int(distance[sink])

    return total_flow, total_cost


def assign_panel_round(
    projects: list[StudentProjectAllocation],
    lecturers: list[dict],
    conflicts: dict[int, set[int]],
    excluded: dict[int, set[int]],
    current_load: Counter,
    seed: int,
    round_no: int,
):
    eligible_lecturers = [
        lecturer
        for lecturer in lecturers
        if lecturer["is_available"]
        and current_load[lecturer["user_id"]] < lecturer["max_panel_load"]
    ]
    project_count = len(projects)
    lecturer_count = len(eligible_lecturers)
    source = 0
    first_project_node = 1
    first_lecturer_node = first_project_node + project_count
    sink = first_lecturer_node + lecturer_count
    graph = [[] for _ in range(sink + 1)]
    choice_edges: dict[tuple[int, int], FlowEdge] = {}

    for project_index, project in enumerate(projects):
        project_node = first_project_node + project_index
        add_flow_edge(graph, source, project_node, 1, 0)
        for lecturer_index, lecturer in enumerate(eligible_lecturers):
            lecturer_id = lecturer["user_id"]
            if lecturer_id == project.supervisor_user_id:
                continue
            if lecturer_id in conflicts.get(project.id, set()):
                continue
            if lecturer_id in excluded.get(project.id, set()):
                continue
            lecturer_node = first_lecturer_node + lecturer_index
            cost = (
                expertise_cost(project.project_area, lecturer)
                + stable_random_cost(project.id, lecturer_id, seed, round_no)
            )
            choice_edges[(project.id, lecturer_id)] = add_flow_edge(
                graph,
                project_node,
                lecturer_node,
                1,
                cost,
            )

    for lecturer_index, lecturer in enumerate(eligible_lecturers):
        lecturer_id = lecturer["user_id"]
        lecturer_node = first_lecturer_node + lecturer_index
        remaining = lecturer["max_panel_load"] - current_load[lecturer_id]
        for slot in range(remaining):
            marginal_load = current_load[lecturer_id] + slot + 1
            add_flow_edge(
                graph,
                lecturer_node,
                sink,
                1,
                marginal_load * marginal_load * 100,
            )

    flow, total_cost = min_cost_flow(graph, source, sink, project_count)
    if flow != project_count:
        raise PanelAllocationError(
            "There are not enough eligible lecturer slots to assign two panels "
            "to every project. Check availability, capacity, and conflicts."
        )

    selected: dict[int, int] = {}
    for (project_id, lecturer_id), edge in choice_edges.items():
        if edge.capacity == 0:
            selected[project_id] = lecturer_id
            current_load[lecturer_id] += 1
    return selected, total_cost


def generate_panel_assignments(
    db: Session,
    coordinator_user_id: int,
    random_seed: int | None = None,
):
    sync_existing_approved_own_proposals(db)
    projects = (
        db.query(StudentProjectAllocation)
        .filter(StudentProjectAllocation.is_active.is_(True))
        .order_by(StudentProjectAllocation.id.asc())
        .all()
    )
    if not projects:
        raise PanelAllocationError(
            "No confirmed student project allocations are available. "
            "Approve ranked-title students or own-title proposals first."
        )

    published_count = (
        db.query(PanelAssignment)
        .filter(PanelAssignment.status == "published")
        .count()
    )
    if published_count:
        raise PanelAllocationError(
            "Published panel assignments cannot be regenerated."
        )

    lecturers = ensure_lecturer_settings(db)
    if len([item for item in lecturers if item["is_available"]]) < 3:
        raise PanelAllocationError(
            "At least three available lecturers are required for panel allocation."
        )

    conflicts: dict[int, set[int]] = defaultdict(set)
    for conflict in db.query(PanelConflict).all():
        conflicts[conflict.project_allocation_id].add(conflict.lecturer_user_id)

    seed = random_seed or secrets.randbelow(2_147_483_646) + 1
    current_load: Counter = Counter()
    first_panels, first_cost = assign_panel_round(
        projects,
        lecturers,
        conflicts,
        excluded=defaultdict(set),
        current_load=current_load,
        seed=seed,
        round_no=1,
    )
    excluded = {
        project.id: {first_panels[project.id]}
        for project in projects
    }
    second_panels, second_cost = assign_panel_round(
        projects,
        lecturers,
        conflicts,
        excluded=excluded,
        current_load=current_load,
        seed=seed,
        round_no=2,
    )

    db.query(PanelAssignment).delete(synchronize_session=False)
    run = PanelAllocationRun(
        random_seed=seed,
        status="validated",
        total_projects=len(projects),
        total_assigned=len(projects),
        objective_score=float(first_cost + second_cost),
        created_by_user_id=coordinator_user_id,
        validated_by_user_id=coordinator_user_id,
        validated_at=utc_now(),
    )
    db.add(run)
    db.flush()

    for project in projects:
        db.add(
            PanelAssignment(
                project_allocation_id=project.id,
                allocation_run_id=run.id,
                panel_one_user_id=first_panels[project.id],
                panel_two_user_id=second_panels[project.id],
                status="ready",
                allocation_method="automatic",
                assignment_score=float(first_cost + second_cost),
                created_by_user_id=coordinator_user_id,
                validated_at=utc_now(),
            )
        )
    db.commit()
    return get_panel_allocation_state(db)


def assignment_workload(assignments: list[PanelAssignment]) -> Counter:
    workload: Counter = Counter()
    for assignment in assignments:
        workload[assignment.panel_one_user_id] += 1
        workload[assignment.panel_two_user_id] += 1
    return workload


def panel_assignment_views(db: Session, include_revisions: bool = True):
    assignments = db.query(PanelAssignment).all()
    revisions = {
        item.assignment_id: item for item in db.query(PanelAssignmentRevision).all()
    } if include_revisions else {}
    # Detached views avoid modifying live ORM rows while reviewing revisions.
    return [
        SimpleNamespace(
            id=item.id,
            project_allocation_id=item.project_allocation_id,
            panel_one_user_id=revisions.get(item.id, item).panel_one_user_id,
            panel_two_user_id=revisions.get(item.id, item).panel_two_user_id,
            status=revisions.get(item.id, item).status,
            allocation_method="manual" if item.id in revisions else item.allocation_method,
        )
        for item in assignments
    ]


def validate_panel_state(db: Session, include_revisions: bool = True) -> list[str]:
    projects = (
        db.query(StudentProjectAllocation)
        .filter(StudentProjectAllocation.is_active.is_(True))
        .all()
    )
    assignment_map = {
        assignment.project_allocation_id: assignment
        for assignment in panel_assignment_views(db, include_revisions=include_revisions)
    }
    lecturer_map = {
        lecturer["user_id"]: lecturer
        for lecturer in ensure_lecturer_settings(db)
    }
    conflicts: dict[int, set[int]] = defaultdict(set)
    for conflict in db.query(PanelConflict).all():
        conflicts[conflict.project_allocation_id].add(conflict.lecturer_user_id)

    issues = []
    workload = assignment_workload(list(assignment_map.values()))
    for project in projects:
        assignment = assignment_map.get(project.id)
        if not assignment:
            issues.append(f"{project.project_title} does not have two panel members.")
            continue
        panel_ids = [assignment.panel_one_user_id, assignment.panel_two_user_id]
        if panel_ids[0] == panel_ids[1]:
            issues.append(f"{project.project_title} has duplicate panel members.")
        if project.supervisor_user_id in panel_ids:
            issues.append(f"{project.project_title} includes its supervisor as a panel.")
        for lecturer_id in panel_ids:
            lecturer = lecturer_map.get(lecturer_id)
            if not lecturer or not lecturer["is_available"]:
                issues.append(f"{project.project_title} includes an unavailable lecturer.")
            if lecturer_id in conflicts.get(project.id, set()):
                issues.append(f"{project.project_title} has a declared panel conflict.")

    for lecturer_id, count in workload.items():
        lecturer = lecturer_map.get(lecturer_id)
        if lecturer and count > lecturer["max_panel_load"]:
            issues.append(
                f"{lecturer['name']} exceeds the panel workload limit "
                f"({count}/{lecturer['max_panel_load']})."
            )
    return issues


def lock_panel_assignments(db: Session):
    # Serialize coordinator writes so validation and publication see one batch.
    return (
        db.query(PanelAssignment)
        .order_by(PanelAssignment.id.asc())
        .populate_existing()
        .with_for_update()
        .all()
    )


def stage_panel_assignment(
    db: Session,
    assignment: PanelAssignment,
    panel_one_user_id: int,
    panel_two_user_id: int,
):
    project = db.get(StudentProjectAllocation, assignment.project_allocation_id)
    if not project or not project.is_active:
        raise PanelAllocationError("Active project allocation not found.")
    if panel_one_user_id == panel_two_user_id:
        raise PanelAllocationError("Panel 1 and Panel 2 must be different lecturers.")
    if project.supervisor_user_id in {panel_one_user_id, panel_two_user_id}:
        raise PanelAllocationError("The project supervisor cannot be a panel member.")

    lecturer_map = {item["user_id"]: item for item in ensure_lecturer_settings(db)}
    for lecturer_id in (panel_one_user_id, panel_two_user_id):
        lecturer = lecturer_map.get(lecturer_id)
        if not lecturer or not lecturer["is_available"]:
            raise PanelAllocationError("Selected panel lecturer is not available.")
        if db.query(PanelConflict).filter(
            PanelConflict.project_allocation_id == project.id,
            PanelConflict.lecturer_user_id == lecturer_id,
        ).first():
            raise PanelAllocationError("Selected lecturer has a conflict for this project.")

    if assignment.status == "published":
        target = db.get(PanelAssignmentRevision, assignment.id)
        if target is None:
            target = PanelAssignmentRevision(assignment_id=assignment.id)
            db.add(target)
    else:
        target = assignment
        assignment.allocation_method = "manual"
        assignment.published_at = None
    target.panel_one_user_id = panel_one_user_id
    target.panel_two_user_id = panel_two_user_id
    target.status = "needs_review"
    target.validated_at = None
    # SessionLocal disables autoflush. Subsequent validation must see these edits.
    db.flush()


def update_panel_assignment(
    db: Session,
    assignment: PanelAssignment,
    panel_one_user_id: int,
    panel_two_user_id: int,
):
    try:
        lock_panel_assignments(db)
        stage_panel_assignment(db, assignment, panel_one_user_id, panel_two_user_id)
        workload = assignment_workload(panel_assignment_views(db))
        for lecturer in ensure_lecturer_settings(db):
            if workload[lecturer["user_id"]] > lecturer["max_panel_load"]:
                raise PanelAllocationError(
                    f"{lecturer['name']} has reached the panel workload limit."
                )
        db.commit()
        return get_panel_allocation_state(db)
    except PanelAllocationError:
        db.rollback()
        raise


def validate_panel_assignments(
    db: Session,
    coordinator_user_id: int,
    updates: list[dict] | None = None,
):
    try:
        assignments = lock_panel_assignments(db)
        by_id = {item.id: item for item in assignments}
        seen = set()
        for update in updates or []:
            assignment_id = update["assignment_id"]
            if assignment_id in seen:
                raise PanelAllocationError("An assignment may only appear once in a validation request.")
            seen.add(assignment_id)
            assignment = by_id.get(assignment_id)
            if assignment is None:
                raise PanelAllocationError("Panel assignment not found.")
            stage_panel_assignment(
                db, assignment, update["panel_one_user_id"], update["panel_two_user_id"],
            )

        # Check the final combined batch, allowing balanced swaps between projects.
        issues = validate_panel_state(db)
        if issues:
            raise PanelAllocationError(" ".join(issues))
        now = utc_now()
        revisions = {item.assignment_id: item for item in db.query(PanelAssignmentRevision).all()}
        changed = []
        for assignment in assignments:
            target = revisions.get(assignment.id, assignment)
            if target.status != "published":
                target.status = "ready"
                target.validated_at = now
                changed.append(assignment)
        run_ids = {item.allocation_run_id for item in changed if item.allocation_run_id}
        if run_ids:
            db.query(PanelAllocationRun).filter(PanelAllocationRun.id.in_(run_ids)).update(
                {
                    PanelAllocationRun.status: "validated",
                    PanelAllocationRun.validated_by_user_id: coordinator_user_id,
                    PanelAllocationRun.validated_at: now,
                },
                synchronize_session=False,
            )
        db.commit()
        return get_panel_allocation_state(db)
    except PanelAllocationError:
        db.rollback()
        raise


def publish_panel_assignments(db: Session, coordinator_user_id: int):
    try:
        assignments = lock_panel_assignments(db)
        if not assignments:
            raise PanelAllocationError("No panel assignments are available to publish.")
        revisions = {item.assignment_id: item for item in db.query(PanelAssignmentRevision).all()}
        for assignment in assignments:
            target = revisions.get(assignment.id, assignment)
            if target.status not in {"ready", "published"} or (
                target.status == "ready" and target.validated_at is None
            ):
                raise PanelAllocationError("Validate all manual overrides before publishing.")
        issues = validate_panel_state(db)
        if issues:
            raise PanelAllocationError(" ".join(issues))

        now = utc_now()
        changed = []
        for assignment in assignments:
            revision = revisions.get(assignment.id)
            if revision:
                assignment.panel_one_user_id = revision.panel_one_user_id
                assignment.panel_two_user_id = revision.panel_two_user_id
                assignment.allocation_method = "manual"
                assignment.validated_at = revision.validated_at
                db.delete(revision)
            if revision or assignment.status != "published":
                assignment.status = "published"
                assignment.published_at = now
                changed.append(assignment)
        run_ids = {item.allocation_run_id for item in changed if item.allocation_run_id}
        if run_ids:
            db.query(PanelAllocationRun).filter(PanelAllocationRun.id.in_(run_ids)).update(
                {
                    PanelAllocationRun.status: "published",
                    PanelAllocationRun.published_by_user_id: coordinator_user_id,
                    PanelAllocationRun.published_at: now,
                },
                synchronize_session=False,
            )
        db.commit()
        return get_panel_allocation_state(db)
    except PanelAllocationError:
        db.rollback()
        raise


def get_panel_allocation_state(db: Session, include_revisions: bool = True):
    projects = (
        db.query(StudentProjectAllocation)
        .filter(StudentProjectAllocation.is_active.is_(True))
        .order_by(StudentProjectAllocation.id.asc())
        .all()
    )
    assignments = panel_assignment_views(db, include_revisions=include_revisions)
    assignment_map = {
        assignment.project_allocation_id: assignment
        for assignment in assignments
    }
    user_ids = {
        user_id
        for project in projects
        for user_id in (project.student_user_id, project.supervisor_user_id)
    }
    for assignment in assignments:
        user_ids.update(
            (assignment.panel_one_user_id, assignment.panel_two_user_id)
        )
    users = {
        user.id: user
        for user in db.query(User).filter(User.id.in_(user_ids)).all()
    } if user_ids else {}
    student_profiles = {
        profile.user_id: profile
        for profile in db.query(StudentProfile)
        .filter(StudentProfile.user_id.in_([item.student_user_id for item in projects]))
        .all()
    } if projects else {}
    lecturer_profiles = {
        profile.user_id: profile
        for profile in db.query(LecturerProfile).all()
    }
    workload = assignment_workload(assignments)
    lecturers = ensure_lecturer_settings(db)

    rows = []
    for project in projects:
        assignment = assignment_map.get(project.id)
        panel_ids = (
            [assignment.panel_one_user_id, assignment.panel_two_user_id]
            if assignment
            else []
        )
        student = users.get(project.student_user_id)
        supervisor = users.get(project.supervisor_user_id)
        rows.append({
            "id": assignment.id if assignment else None,
            "project_allocation_id": project.id,
            "student_user_id": project.student_user_id,
            "student_name": user_display_name(
                student,
                student_profiles.get(project.student_user_id),
            ),
            "matric_number": (
                student_profiles.get(project.student_user_id).matric_number
                if student_profiles.get(project.student_user_id)
                else None
            ),
            "project_title": project.project_title,
            "project_area": project.project_area
            or department_to_area(
                lecturer_profiles.get(project.supervisor_user_id).department
                if lecturer_profiles.get(project.supervisor_user_id)
                else None
            ),
            "supervisor_user_id": project.supervisor_user_id,
            "supervisor_name": user_display_name(
                supervisor,
                lecturer_profiles.get(project.supervisor_user_id),
            ),
            "source_type": project.source_type,
            "selected_rank": project.selected_rank,
            "source_reference": project.source_reference,
            "panel_one_user_id": panel_ids[0] if panel_ids else None,
            "panel_two_user_id": panel_ids[1] if panel_ids else None,
            "panel_one_name": (
                user_display_name(
                    users.get(panel_ids[0]),
                    lecturer_profiles.get(panel_ids[0]),
                )
                if panel_ids
                else None
            ),
            "panel_two_name": (
                user_display_name(
                    users.get(panel_ids[1]),
                    lecturer_profiles.get(panel_ids[1]),
                )
                if panel_ids
                else None
            ),
            "status": assignment.status if assignment else "unassigned",
            "allocation_method": (
                assignment.allocation_method
                if assignment
                else None
            ),
        })

    lecturer_rows = [
        {
            **lecturer,
            "assigned_count": workload[lecturer["user_id"]],
        }
        for lecturer in lecturers
    ]
    issues = validate_panel_state(db, include_revisions=include_revisions) if projects else []
    return {
        "assignments": rows,
        "lecturers": lecturer_rows,
        "issues": issues,
        "is_published": bool(assignments) and len(assignments) == len(projects)
        and all(item.status == "published" for item in assignments),
        "has_published_assignments": db.query(PanelAssignment)
        .filter(PanelAssignment.status == "published").first() is not None,
    }
