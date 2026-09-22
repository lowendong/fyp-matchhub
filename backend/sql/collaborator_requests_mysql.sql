-- Additive migration. Existing project assignments are preserved.
-- Access now also requires an approved request for the account email.
CREATE TABLE IF NOT EXISTS collaborator_requests (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    project_allocation_id INT NOT NULL,
    student_user_id INT NOT NULL,
    name VARCHAR(160) NOT NULL,
    email VARCHAR(255) NOT NULL,
    organization VARCHAR(255) NULL,
    consent_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    review_note TEXT NULL,
    reviewed_by_user_id INT NULL,
    reviewed_at DATETIME NULL,
    submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_collaborator_request_project (project_allocation_id),
    KEY ix_collaborator_request_email (email),
    KEY ix_collaborator_request_student (student_user_id),
    FOREIGN KEY (project_allocation_id) REFERENCES student_project_allocations(id) ON DELETE CASCADE,
    FOREIGN KEY (student_user_id) REFERENCES users(id),
    FOREIGN KEY (reviewed_by_user_id) REFERENCES users(id),
    CONSTRAINT ck_collaborator_request_status CHECK (status IN ('pending', 'approved', 'rejected'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS collaborator_email_verifications (
    email VARCHAR(255) NOT NULL PRIMARY KEY,
    code_hash VARCHAR(255) NOT NULL,
    expires_at DATETIME NOT NULL,
    sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    attempts INT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
