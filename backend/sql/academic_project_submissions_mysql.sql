CREATE TABLE IF NOT EXISTS academic_project_submissions (
    id INT NOT NULL AUTO_INCREMENT,
    project_allocation_id INT NOT NULL,
    project_phase INT NOT NULL DEFAULT 1,
    submission_type VARCHAR(30) NOT NULL,
    link_url VARCHAR(2048) NOT NULL,
    submitted_by_user_id INT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_academic_submission_phase_type (project_allocation_id, project_phase, submission_type),
    KEY ix_academic_project_submissions_project_allocation_id (project_allocation_id),
    KEY ix_academic_project_submissions_submission_type (submission_type),
    CONSTRAINT fk_academic_submission_project
        FOREIGN KEY (project_allocation_id) REFERENCES student_project_allocations (id)
        ON DELETE CASCADE,
    CONSTRAINT fk_academic_submission_student
        FOREIGN KEY (submitted_by_user_id) REFERENCES users (id)
        ON DELETE RESTRICT,
    CONSTRAINT ck_academic_submission_phase CHECK (project_phase IN (1, 2)),
    CONSTRAINT ck_academic_submission_type
        CHECK (submission_type IN ('monitoring', 'viva', 'final_report'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
