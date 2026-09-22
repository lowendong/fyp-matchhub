CREATE TABLE IF NOT EXISTS project_collaborator_assignments (
    id INT NOT NULL AUTO_INCREMENT,
    project_allocation_id INT NOT NULL,
    collaborator_user_id INT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_project_collaborator_allocation (project_allocation_id),
    KEY ix_project_collaborator_user (collaborator_user_id),
    CONSTRAINT fk_project_collaborator_allocation
        FOREIGN KEY (project_allocation_id) REFERENCES student_project_allocations (id)
        ON DELETE CASCADE,
    CONSTRAINT fk_project_collaborator_user
        FOREIGN KEY (collaborator_user_id) REFERENCES users (id)
        ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
