CREATE TABLE IF NOT EXISTS academic_project_evaluations (
    id INT NOT NULL AUTO_INCREMENT,
    submission_id INT NOT NULL,
    evaluator_user_id INT NOT NULL,
    panel_slot INT NOT NULL,
    overall_result VARCHAR(50) NULL,
    feedback TEXT NULL,
    criteria JSON NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'draft',
    published_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_academic_evaluation_submission_evaluator (submission_id, evaluator_user_id),
    KEY ix_academic_project_evaluations_submission_id (submission_id),
    KEY ix_academic_project_evaluations_evaluator_user_id (evaluator_user_id),
    CONSTRAINT fk_academic_evaluation_submission
        FOREIGN KEY (submission_id) REFERENCES academic_project_submissions (id)
        ON DELETE CASCADE,
    CONSTRAINT fk_academic_evaluation_evaluator
        FOREIGN KEY (evaluator_user_id) REFERENCES users (id)
        ON DELETE RESTRICT,
    CONSTRAINT ck_academic_evaluation_panel_slot CHECK (panel_slot IN (1, 2)),
    CONSTRAINT ck_academic_evaluation_status CHECK (status IN ('draft', 'published'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
