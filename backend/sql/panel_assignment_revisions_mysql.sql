-- Additive migration: existing published panel assignments are preserved.
CREATE TABLE IF NOT EXISTS panel_assignment_revisions (
    assignment_id INT NOT NULL,
    panel_one_user_id INT NOT NULL,
    panel_two_user_id INT NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'needs_review',
    validated_at DATETIME NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (assignment_id),
    FOREIGN KEY (assignment_id) REFERENCES panel_assignments(id) ON DELETE CASCADE,
    FOREIGN KEY (panel_one_user_id) REFERENCES users(id) ON DELETE RESTRICT,
    FOREIGN KEY (panel_two_user_id) REFERENCES users(id) ON DELETE RESTRICT,
    CONSTRAINT ck_panel_revision_distinct_members CHECK (panel_one_user_id <> panel_two_user_id),
    CONSTRAINT ck_panel_revision_status CHECK (status IN ('needs_review', 'ready'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
