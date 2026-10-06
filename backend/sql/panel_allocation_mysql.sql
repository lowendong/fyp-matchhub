-- Panel-allocation schema for MySQL 8+.
-- SQLAlchemy also creates these tables automatically when the FastAPI app starts.

CREATE TABLE IF NOT EXISTS student_project_allocations (
    id INT NOT NULL AUTO_INCREMENT,
    student_user_id INT NOT NULL,
    source_type VARCHAR(30) NOT NULL,
    fyp_title_id INT NULL,
    own_proposal_id INT NULL,
    supervisor_user_id INT NOT NULL,
    project_title VARCHAR(255) NOT NULL,
    project_area VARCHAR(255) NULL,
    selected_rank INT NULL,
    source_reference VARCHAR(255) NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    active_student_user_id INT GENERATED ALWAYS AS (CASE WHEN is_active = 1 THEN student_user_id ELSE NULL END) VIRTUAL,
    allocated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (id),
    KEY ix_project_allocation_student_history (student_user_id),
    UNIQUE KEY uq_project_allocation_active_student (active_student_user_id),
    KEY ix_project_allocation_title (fyp_title_id),
    KEY ix_project_allocation_proposal (own_proposal_id),
    KEY ix_project_allocation_supervisor (supervisor_user_id),
    CONSTRAINT fk_project_allocation_student FOREIGN KEY (student_user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_project_allocation_title FOREIGN KEY (fyp_title_id) REFERENCES fyp_titles(id) ON DELETE RESTRICT,
    CONSTRAINT fk_project_allocation_proposal FOREIGN KEY (own_proposal_id) REFERENCES student_own_proposals(id) ON DELETE RESTRICT,
    CONSTRAINT fk_project_allocation_supervisor FOREIGN KEY (supervisor_user_id) REFERENCES users(id) ON DELETE RESTRICT,
    CONSTRAINT ck_project_allocation_source CHECK (
        (source_type = 'ranked_title' AND fyp_title_id IS NOT NULL AND own_proposal_id IS NULL)
        OR (source_type = 'own_proposal' AND own_proposal_id IS NOT NULL AND fyp_title_id IS NULL)
    ),
    CONSTRAINT ck_project_allocation_rank CHECK (selected_rank IS NULL OR selected_rank BETWEEN 1 AND 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS panel_lecturer_settings (
    lecturer_user_id INT NOT NULL,
    is_available BOOLEAN NOT NULL DEFAULT TRUE,
    max_panel_load INT NOT NULL DEFAULT 6,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (lecturer_user_id),
    CONSTRAINT fk_panel_setting_lecturer FOREIGN KEY (lecturer_user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT ck_panel_lecturer_nonnegative_load CHECK (max_panel_load >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS panel_allocation_runs (
    id INT NOT NULL AUTO_INCREMENT,
    random_seed INT NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'draft',
    total_projects INT NOT NULL DEFAULT 0,
    total_assigned INT NOT NULL DEFAULT 0,
    objective_score DOUBLE NULL,
    created_by_user_id INT NOT NULL,
    validated_by_user_id INT NULL,
    published_by_user_id INT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    validated_at DATETIME(6) NULL,
    published_at DATETIME(6) NULL,
    PRIMARY KEY (id),
    CONSTRAINT fk_panel_run_creator FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
    CONSTRAINT fk_panel_run_validator FOREIGN KEY (validated_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT fk_panel_run_publisher FOREIGN KEY (published_by_user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS panel_assignments (
    id INT NOT NULL AUTO_INCREMENT,
    project_allocation_id INT NOT NULL,
    allocation_run_id INT NULL,
    panel_one_user_id INT NOT NULL,
    panel_two_user_id INT NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'draft',
    allocation_method VARCHAR(30) NOT NULL DEFAULT 'automatic',
    assignment_score DOUBLE NULL,
    created_by_user_id INT NOT NULL,
    validated_at DATETIME(6) NULL,
    published_at DATETIME(6) NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    PRIMARY KEY (id),
    UNIQUE KEY uq_panel_assignment_project (project_allocation_id),
    KEY ix_panel_assignment_run (allocation_run_id),
    KEY ix_panel_assignment_panel_one (panel_one_user_id),
    KEY ix_panel_assignment_panel_two (panel_two_user_id),
    KEY ix_panel_assignments_status (status),
    CONSTRAINT fk_panel_assignment_project FOREIGN KEY (project_allocation_id) REFERENCES student_project_allocations(id) ON DELETE CASCADE,
    CONSTRAINT fk_panel_assignment_run FOREIGN KEY (allocation_run_id) REFERENCES panel_allocation_runs(id) ON DELETE SET NULL,
    CONSTRAINT fk_panel_assignment_one FOREIGN KEY (panel_one_user_id) REFERENCES users(id) ON DELETE RESTRICT,
    CONSTRAINT fk_panel_assignment_two FOREIGN KEY (panel_two_user_id) REFERENCES users(id) ON DELETE RESTRICT,
    CONSTRAINT fk_panel_assignment_creator FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
    CONSTRAINT ck_panel_assignment_distinct_members CHECK (panel_one_user_id <> panel_two_user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS panel_conflicts (
    id INT NOT NULL AUTO_INCREMENT,
    project_allocation_id INT NOT NULL,
    lecturer_user_id INT NOT NULL,
    reason VARCHAR(500) NULL,
    created_by_user_id INT NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (id),
    UNIQUE KEY uq_panel_conflict_project_lecturer (project_allocation_id, lecturer_user_id),
    KEY ix_panel_conflict_lecturer (lecturer_user_id),
    CONSTRAINT fk_panel_conflict_project FOREIGN KEY (project_allocation_id) REFERENCES student_project_allocations(id) ON DELETE CASCADE,
    CONSTRAINT fk_panel_conflict_lecturer FOREIGN KEY (lecturer_user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_panel_conflict_creator FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
