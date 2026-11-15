import hashlib
import math
import secrets
from collections import Counter, defaultdict, deque
from datetime import datetime, timezone
from types import SimpleNamespace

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
    application_round: int = 1,
) -> StudentProjectAllocation:
    lock_topic_registry(db)
    ranking = (
        db.query(StudentFypRanking)
        .populate_existing()
        .filter(
            StudentFypRanking.student_id == student.id,
            StudentFypRanking.fyp_title_id == fyp_title.id,
            StudentFypRanking.application_round == application_round,
        )
        .first()
    )
    if ranking and ranking.review_status == "Rejected":
        raise PanelAllocationError("This application has already been rejected.")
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
        source_reference=f"Round {application_round} · Ranked title · Choice {rank_position} allocated",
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
        source_reference=f"Round {proposal.application_round} · Own title · supervisor accepted",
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


def assign_panel_pairs(
    projects: list[StudentProjectAllocation],
    lecturers: list[dict],
    conflicts: dict[int, set[int]],
    current_load: Counter,
    seed: int,
):
    """Allocate both members together; each project/lecturer edge has capacity one."""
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
    candidate_ids: dict[int, list[int]] = defaultdict(list)

    for project_index, project in enumerate(projects):
        project_node = first_project_node + project_index
        add_flow_edge(graph, source, project_node, 2, 0)
        for lecturer_index, lecturer in enumerate(eligible_lecturers):
            lecturer_id = lecturer["user_id"]
            if lecturer_id == project.supervisor_user_id:
                continue
            if lecturer_id in conflicts.get(project.id, set()):
                continue
            lecturer_node = first_lecturer_node + lecturer_index
            cost = (
                expertise_cost(project.project_area, lecturer)
                + stable_random_cost(project.id, lecturer_id, seed, 0)
            )
            candidate_ids[project.id].append(lecturer_id)
            choice_edges[(project.id, lecturer_id)] = add_flow_edge(
                graph,
                project_node,
                lecturer_node,
                1,
                cost,
            )

    unavailable = sum(not item["is_available"] for item in lecturers)
    full = sum(
        item["is_available"] and current_load[item["user_id"]] >= item["max_panel_load"]
        for item in lecturers
    )
    insufficient = [project for project in projects if len(candidate_ids[project.id]) < 2]
    if insufficient:
        details = [
            f"{project.project_title} (project #{project.id}) has only "
            f"{len(candidate_ids[project.id])} eligible lecturer(s); two are required "
            f"after excluding its supervisor and {len(conflicts.get(project.id, set()))} declared conflict(s)."
            for project in insufficient
        ]
        raise PanelAllocationError(
            " ".join(details)
            + f" {unavailable} lecturer(s) are unavailable and {full} have no remaining capacity. "
            "Adjust availability, capacity or conflicts, or review existing assignments."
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

    flow, total_cost = min_cost_flow(graph, source, sink, project_count * 2)
    selected: dict[int, list[int]] = defaultdict(list)
    for (project_id, lecturer_id), edge in choice_edges.items():
        if edge.capacity == 0:
            selected[project_id].append(lecturer_id)
    if flow != project_count * 2:
        blocked = [
            f"{project.project_title} (project #{project.id}, "
            f"{len(candidate_ids[project.id])} eligible lecturers)"
            for project in projects if len(selected[project.id]) < 2
        ]
        raise PanelAllocationError(
            f"Only {flow} of {project_count * 2} panel positions can be filled. "
            f"Projects still needing capacity: {'; '.join(blocked)}. "
            "Their eligible lecturers share insufficient remaining capacity. "
            "Increase capacity, make more lecturers available or review conflicts."
        )
    for panel_ids in selected.values():
        panel_ids.sort()
        for lecturer_id in panel_ids:
            current_load[lecturer_id] += 1
    return selected, total_cost


def generate_panel_assignments(
    db: Session,
    coordinator_user_id: int,
    random_seed: int | None = None,
    mode: str = "missing",
):
    try:
        if mode not in {"missing", "rebalance_unpublished", "rebalance_ready"}:
            raise PanelAllocationError("Choose a valid panel generation mode.")
        # Proposal synchronization may acquire the topic registry lock. Keep the
        # same topic-before-project order used by project approval transactions.
        sync_existing_approved_own_proposals(db)
        assignments = lock_panel_assignments(db)
        projects = active_panel_projects(db)
        if not projects:
            raise PanelAllocationError(
                "No confirmed student project allocations are available. "
                "Approve ranked-title students or own-title proposals first."
            )
        assignment_map = {item.project_allocation_id: item for item in assignments}
        ready_revisions = {}
        if mode == "rebalance_ready":
            revisions = {item.assignment_id: item for item in db.query(PanelAssignmentRevision).all()}
            ready_assignments = [item for item in assignments if revisions.get(item.id, item).status == "ready"]
            ready_project_ids = {item.project_allocation_id for item in ready_assignments}
            targets = [project for project in projects if project.id in ready_project_ids]
            ready_revisions = {
                item.project_allocation_id: revisions[item.id]
                for item in ready_assignments if item.id in revisions
            }
        else:
            targets = [
                project for project in projects
                if project.id not in assignment_map
                or (mode == "rebalance_unpublished" and assignment_map[project.id].status != "published")
            ]
        if not targets:
            db.commit()
            return {**get_panel_allocation_state(db), "generated_count": 0}

        target_ids = {project.id for project in targets}
        lecturers = ensure_lecturer_settings(db)
        conflicts = panel_conflict_map(db)
        # Reserve both the saved and live pairs outside the batch. Live panels
        # within a Ready batch release their capacity when that batch is published.
        live_load = assignment_workload([
            item for item in panel_assignment_views(db, include_revisions=False)
            if item.project_allocation_id not in target_ids
        ])
        proposed_load = assignment_workload([
            item for item in panel_assignment_views(db)
            if item.project_allocation_id not in target_ids
        ])
        current_load = live_load | proposed_load
        seed = random_seed if random_seed is not None else secrets.randbelow(2_147_483_646) + 1
        panels, total_cost = assign_panel_pairs(targets, lecturers, conflicts, current_load, seed)

        now = utc_now()
        # The existing run metadata belongs to base assignments. Keep the
        # published record intact when updating an already-staged revision.
        base_count = len(targets) - len(ready_revisions)
        if base_count:
            run = PanelAllocationRun(
                random_seed=seed,
                status="validated",
                total_projects=base_count,
                total_assigned=base_count,
                objective_score=float(total_cost),
                created_by_user_id=coordinator_user_id,
                validated_by_user_id=coordinator_user_id,
                validated_at=now,
            )
            db.add(run)
            db.flush()
        for project in targets:
            revision = ready_revisions.get(project.id)
            if revision is not None:
                revision.panel_one_user_id, revision.panel_two_user_id = panels[project.id]
                revision.validated_at = now
                continue
            assignment = assignment_map.get(project.id)
            if assignment is None:
                assignment = PanelAssignment(
                    project_allocation_id=project.id,
                    created_by_user_id=coordinator_user_id,
                )
                db.add(assignment)
            assignment.allocation_run_id = run.id
            assignment.panel_one_user_id, assignment.panel_two_user_id = panels[project.id]
            assignment.status = "ready"
            assignment.allocation_method = "automatic"
            assignment.assignment_score = float(total_cost)
            assignment.validated_at = now
            assignment.published_at = None
        db.flush()
        issues = validate_panel_state(db)
        if issues:
            raise PanelAllocationError(" ".join(issues))
        db.commit()
        return {**get_panel_allocation_state(db), "generated_count": len(targets)}
    except Exception:
        db.rollback()
        raise


def assignment_workload(assignments: list[PanelAssignment]) -> Counter:
    workload: Counter = Counter()
    for assignment in assignments:
        workload[assignment.panel_one_user_id] += 1
        workload[assignment.panel_two_user_id] += 1
    return workload


def active_panel_projects(db: Session):
    return (
        db.query(StudentProjectAllocation)
        .filter(StudentProjectAllocation.is_active.is_(True))
        .order_by(StudentProjectAllocation.id.asc())
        .all()
    )


def panel_conflict_map(db: Session):
    conflicts: dict[int, set[int]] = defaultdict(set)
    for conflict in db.query(PanelConflict).all():
        conflicts[conflict.project_allocation_id].add(conflict.lecturer_user_id)
    return conflicts


def panel_assignment_views(db: Session, include_revisions: bool = True):
    assignments = (
        db.query(PanelAssignment)
        .join(StudentProjectAllocation, PanelAssignment.project_allocation_id == StudentProjectAllocation.id)
        .filter(StudentProjectAllocation.is_active.is_(True))
        .order_by(PanelAssignment.id.asc())
        .all()
    )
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
            validated_at=revisions.get(item.id, item).validated_at,
            has_pending_revision=item.id in revisions,
            published_panel_one_user_id=item.panel_one_user_id if item.status == "published" else None,
            published_panel_two_user_id=item.panel_two_user_id if item.status == "published" else None,
        )
        for item in assignments
    ]


def panel_state_issues(projects, assignments, lecturers, conflicts, require_complete=False):
    """Return per-project rule failures and workload failures for a concrete state."""
    active_ids = {item.id for item in projects}
    assignment_map = {item.project_allocation_id: item for item in assignments if item.project_allocation_id in active_ids}
    lecturer_map = {item["user_id"]: item for item in lecturers}
    issues = []
    row_issues: dict[int, list[str]] = defaultdict(list)
    workload = assignment_workload(list(assignment_map.values()))
    for project in projects:
        project_issues = row_issues[project.id]
        label = f"{project.project_title} (project #{project.id})"
        assignment = assignment_map.get(project.id)
        if not assignment:
            if require_complete:
                project_issues.append(f"{label} does not have two panel members.")
                issues.extend(project_issues)
            continue
        panel_ids = [assignment.panel_one_user_id, assignment.panel_two_user_id]
        if panel_ids[0] == panel_ids[1]:
            project_issues.append(f"{label} has duplicate panel members.")
        if project.supervisor_user_id in panel_ids:
            project_issues.append(f"{label} includes its supervisor as a panel.")
        for lecturer_id in panel_ids:
            lecturer = lecturer_map.get(lecturer_id)
            if not lecturer or not lecturer["is_available"]:
                name = lecturer["name"] if lecturer else f"Lecturer #{lecturer_id}"
                project_issues.append(f"{label} includes an unavailable lecturer ({name}).")
            if lecturer_id in conflicts.get(project.id, set()):
                name = lecturer["name"] if lecturer else f"Lecturer #{lecturer_id}"
                project_issues.append(f"{label} has a declared panel conflict with {name}.")
        issues.extend(project_issues)

    for lecturer_id, count in workload.items():
        lecturer = lecturer_map.get(lecturer_id)
        if lecturer and count > lecturer["max_panel_load"]:
            issue = (
                f"{lecturer['name']} exceeds the panel workload limit "
                f"({count}/{lecturer['max_panel_load']})."
            )
            issues.append(issue)
            for project_id, assignment in assignment_map.items():
                if lecturer_id in (assignment.panel_one_user_id, assignment.panel_two_user_id):
                    row_issues[project_id].append(issue)
    return issues, row_issues


def validate_panel_state(db: Session, include_revisions: bool = True) -> list[str]:
    issues, _ = panel_state_issues(
        active_panel_projects(db),
        panel_assignment_views(db, include_revisions=include_revisions),
        ensure_lecturer_settings(db),
        panel_conflict_map(db),
    )
    return issues


def assert_panel_configuration_valid(
    db: Session,
    lecturer_user_ids: set[int] | None = None,
    project_allocation_ids: set[int] | None = None,
):
    """Call after changing settings/conflicts and before committing their transaction.

    Check saved proposals and live publications independently. Optional filters let
    coordinators fix a lecturer or project without being blocked by unrelated data.
    """
    db.flush()
    projects = active_panel_projects(db)
    lecturers = ensure_lecturer_settings(db)
    conflicts = panel_conflict_map(db)
    issues = []
    states = [
        panel_assignment_views(db),
        [item for item in panel_assignment_views(db, include_revisions=False) if item.status == "published"],
    ]
    for assignments in states:
        _, row_issues = panel_state_issues(projects, assignments, lecturers, conflicts)
        for assignment in assignments:
            if lecturer_user_ids is not None or project_allocation_ids is not None:
                if assignment.project_allocation_id not in (project_allocation_ids or set()) and not (
                    {assignment.panel_one_user_id, assignment.panel_two_user_id} & (lecturer_user_ids or set())
                ):
                    continue
            issues.extend(row_issues[assignment.project_allocation_id])
    if issues:
        raise PanelAllocationError(
            "This change would invalidate saved or published panel assignments. "
            + " ".join(dict.fromkeys(issues))
            + " Reassign the affected panels first."
        )


def lock_panel_assignments(db: Session):
    # Project locks serialize the very first generation too, when there are no
    # assignments yet. Lock in one order across settings, validation and publish.
    projects = (
        db.query(StudentProjectAllocation)
        .filter(StudentProjectAllocation.is_active.is_(True))
        .order_by(StudentProjectAllocation.id.asc())
        .populate_existing()
        .with_for_update()
        .all()
    )
    return (
        db.query(PanelAssignment)
        .filter(PanelAssignment.project_allocation_id.in_([item.id for item in projects]))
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
        issues = validate_panel_state(db)
        if issues:
            raise PanelAllocationError(" ".join(issues))
        db.commit()
        return get_panel_allocation_state(db)
    except Exception:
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
        by_project = {item.project_allocation_id: item for item in assignments}
        seen = set()
        for update in updates or []:
            assignment_id = update.get("assignment_id")
            project_id = update.get("project_allocation_id")
            if (assignment_id is None) == (project_id is None):
                raise PanelAllocationError("Specify either an assignment or a project allocation for each change.")
            is_new = False
            if assignment_id is not None:
                assignment = by_id.get(assignment_id)
                if assignment is None:
                    raise PanelAllocationError("Active panel assignment not found.")
                project_id = assignment.project_allocation_id
            else:
                project = db.get(StudentProjectAllocation, project_id)
                if not project or not project.is_active:
                    raise PanelAllocationError("Active project allocation not found.")
                if project_id in by_project:
                    raise PanelAllocationError(
                        "This project already has an assignment. Refresh the page and edit its existing assignment."
                    )
                # Stage and validate this detached object before adding it, so
                # autoflush cannot insert an incomplete or invalid pair.
                assignment = PanelAssignment(
                    project_allocation_id=project_id,
                    created_by_user_id=coordinator_user_id,
                    status="draft",
                )
                is_new = True
            if project_id in seen:
                raise PanelAllocationError("An assignment may only appear once in a validation request.")
            seen.add(project_id)
            stage_panel_assignment(
                db, assignment, update["panel_one_user_id"], update["panel_two_user_id"],
            )
            if is_new:
                db.add(assignment)
                db.flush()
                assignments.append(assignment)
                by_id[assignment.id] = assignment
                by_project[project_id] = assignment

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
    except Exception:
        db.rollback()
        raise


def publish_panel_assignments(
    db: Session,
    coordinator_user_id: int,
    assignment_ids: list[int] | None = None,
):
    try:
        assignments = lock_panel_assignments(db)
        if not assignments:
            raise PanelAllocationError("No panel assignments are available to publish.")
        revisions = {item.assignment_id: item for item in db.query(PanelAssignmentRevision).all()}
        by_id = {item.id: item for item in assignments}
        if assignment_ids is None:
            selected = [
                item for item in assignments
                if revisions.get(item.id, item).status == "ready"
            ]
        else:
            if len(set(assignment_ids)) != len(assignment_ids):
                raise PanelAllocationError("Select each assignment only once.")
            if any(item_id not in by_id for item_id in assignment_ids):
                raise PanelAllocationError("An active selected assignment was not found. Refresh the page.")
            selected = [by_id[item_id] for item_id in assignment_ids]
        if not selected:
            raise PanelAllocationError("No ready assignments are selected. Save and validate changes first.")
        for assignment in selected:
            target = revisions.get(assignment.id, assignment)
            if target.status != "ready" or target.validated_at is None:
                raise PanelAllocationError("Save and validate every selected assignment before publishing.")

        selected_ids = {item.id for item in selected}
        # Unselected publications remain live even if they have pending revisions.
        # Also reserve existing unpublished pairs. A balanced swap that releases
        # live capacity must be published in the same batch as the consuming edit.
        resulting_assignments = [
            SimpleNamespace(
                project_allocation_id=item.project_allocation_id,
                panel_one_user_id=(revisions[item.id].panel_one_user_id if item.id in selected_ids and item.id in revisions else item.panel_one_user_id),
                panel_two_user_id=(revisions[item.id].panel_two_user_id if item.id in selected_ids and item.id in revisions else item.panel_two_user_id),
            )
            for item in assignments
        ]
        issues, _ = panel_state_issues(
            active_panel_projects(db), resulting_assignments,
            ensure_lecturer_settings(db), panel_conflict_map(db),
        )
        if issues:
            raise PanelAllocationError(
                "The selected batch cannot be published while other assignments remain unchanged. "
                + " ".join(issues)
                + " Publish dependent ready changes together, or adjust the proposed panels."
            )

        now = utc_now()
        changed = []
        for assignment in selected:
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
        db.flush()
        if run_ids:
            # A partially published run stays validated until all its active rows
            # are published; row statuses remain the source of truth.
            incomplete_run_ids = {
                item.allocation_run_id for item in assignments
                if item.status != "published"
                or (item.id in revisions and item.id not in selected_ids)
            }
            completed_run_ids = run_ids - incomplete_run_ids
            db.query(PanelAllocationRun).filter(PanelAllocationRun.id.in_(completed_run_ids)).update(
                {
                    PanelAllocationRun.status: "published",
                    PanelAllocationRun.published_by_user_id: coordinator_user_id,
                    PanelAllocationRun.published_at: now,
                },
                synchronize_session=False,
            )
        db.commit()
        return {**get_panel_allocation_state(db), "published_count": len(changed)}
    except Exception:
        db.rollback()
        raise


def get_panel_allocation_state(db: Session, include_revisions: bool = True):
    projects = active_panel_projects(db)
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
        user_ids.update(
            user_id for user_id in (
                assignment.published_panel_one_user_id, assignment.published_panel_two_user_id,
            ) if user_id is not None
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
    lecturer_map = {item["user_id"]: item for item in lecturers}
    published_assignments = [
        item for item in panel_assignment_views(db, include_revisions=False)
        if item.status == "published"
    ]
    published_load = assignment_workload(published_assignments)
    conflicts = panel_conflict_map(db)
    issues, row_issues = panel_state_issues(projects, assignments, lecturers, conflicts)

    rows = []
    for project in projects:
        assignment = assignment_map.get(project.id)
        panel_ids = (
            [assignment.panel_one_user_id, assignment.panel_two_user_id]
            if assignment
            else []
        )
        student = users.get(project.student_user_id)
        student_profile = student_profiles.get(project.student_user_id)
        supervisor = users.get(project.supervisor_user_id)
        published_panel_ids = (
            [assignment.published_panel_one_user_id, assignment.published_panel_two_user_id]
            if assignment and assignment.published_panel_one_user_id is not None else []
        )
        panel_reasons = []
        if assignment and (include_revisions or assignment.status == "published"):
            for lecturer_id in panel_ids:
                lecturer = lecturer_map.get(lecturer_id)
                if not lecturer:
                    panel_reasons.append("Lecturer account is no longer active; review this assignment.")
                    continue
                match = expertise_cost(project.project_area, lecturer)
                reason = (
                    "Matching project area" if match == 0
                    else "Related department or expertise" if match == 60
                    else "Eligible lecturer selected to balance workload" if assignment.allocation_method == "automatic"
                    else "Manually selected lecturer"
                )
                panel_reasons.append(
                    f"{reason}; saved workload {workload[lecturer_id]}/{lecturer['max_panel_load']}."
                )
        if not assignment:
            eligible = [
                item for item in lecturers
                if item["is_available"]
                and item["user_id"] != project.supervisor_user_id
                and item["user_id"] not in conflicts.get(project.id, set())
                and max(workload[item["user_id"]], published_load[item["user_id"]]) < item["max_panel_load"]
            ]
            if len(eligible) < 2:
                row_issues[project.id].append(
                    f"Only {len(eligible)} eligible lecturer(s) have remaining capacity; two are required. "
                    "Review availability, capacity and project conflicts."
                )
        rows.append({
            "id": assignment.id if assignment else None,
            "project_allocation_id": project.id,
            "student_user_id": project.student_user_id,
            "student_name": user_display_name(student, student_profile),
            "matric_number": student_profile.matric_number if student_profile else None,
            "student_programme": student_profile.programme if student_profile else None,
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
            "published_panel_one_user_id": published_panel_ids[0] if published_panel_ids else None,
            "published_panel_two_user_id": published_panel_ids[1] if published_panel_ids else None,
            "published_panel_one_name": (
                user_display_name(users.get(published_panel_ids[0]), lecturer_profiles.get(published_panel_ids[0]))
                if published_panel_ids else None
            ),
            "published_panel_two_name": (
                user_display_name(users.get(published_panel_ids[1]), lecturer_profiles.get(published_panel_ids[1]))
                if published_panel_ids else None
            ),
            "has_pending_revision": assignment.has_pending_revision if assignment else False,
            "panel_reasons": panel_reasons,
            "issues": row_issues[project.id] if include_revisions else [],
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
            "published_count": published_load[lecturer["user_id"]],
        }
        for lecturer in lecturers
    ]
    project_ids = {item.id for item in projects}
    return {
        "assignments": rows,
        "lecturers": lecturer_rows,
        "issues": issues,
        "conflicts": [
            {
                "id": item.id,
                "project_allocation_id": item.project_allocation_id,
                "lecturer_user_id": item.lecturer_user_id,
                "reason": item.reason,
            }
            for item in db.query(PanelConflict).order_by(PanelConflict.id.asc()).all()
            if item.project_allocation_id in project_ids
        ],
        "is_published": bool(assignments) and len(assignments) == len(projects)
        and all(item.status == "published" for item in assignments),
        "has_published_assignments": bool(published_assignments),
    }
