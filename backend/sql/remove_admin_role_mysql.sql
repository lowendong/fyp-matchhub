-- Run once on a database that still has the old administrator role, before
-- starting a backend version without it. Check the accounts this lists first:
--   SELECT id, email FROM users WHERE role = 'admin';
-- They are permanently deleted. If an account is linked to other records, such
-- as sent messages, the delete fails with a foreign key error: run ROLLBACK and stop.

START TRANSACTION;

CREATE TEMPORARY TABLE admin_empty_conversations AS
SELECT DISTINCT participant.conversation_id AS id
FROM conversation_participants AS participant
JOIN users ON users.id = participant.user_id
WHERE users.role = 'admin'
  AND NOT EXISTS (
    SELECT 1 FROM chat_messages WHERE chat_messages.conversation_id = participant.conversation_id
  );

DELETE FROM conversation_participants WHERE conversation_id IN (SELECT id FROM admin_empty_conversations);
DELETE FROM conversations WHERE id IN (SELECT id FROM admin_empty_conversations);
DELETE FROM users WHERE role = 'admin';

COMMIT;

DROP TEMPORARY TABLE admin_empty_conversations;

ALTER TABLE users
  MODIFY role ENUM('student', 'lecturer', 'coordinator', 'collaborator') NOT NULL;
