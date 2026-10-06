import { useEffect, useRef, useState } from 'react';
import { Avatar, ProfilePictureViewer } from './UI.jsx';
import { authStorage } from '../services/api.js';
import { confirmAction } from '../services/appDialogs.js';

export default function ProfilePhotoEditor({ api, currentUser, name, onMessage, onError }) {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [imageUrl, setImageUrl] = useState(currentUser?.profile_picture_url || '');
  const [viewerOpen, setViewerOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => { setImageUrl(currentUser?.profile_picture_url || ''); }, [currentUser?.profile_picture_url]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function chooseFile(event) {
    const next = event.target.files?.[0];
    if (!next) return;
    setError(''); onError(''); onMessage('');
    let message = '';
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(next.type)) message = 'Please choose a PNG, JPG, JPEG, or WEBP image.';
    else if (next.size > 5 * 1024 * 1024) message = 'Profile picture size cannot exceed 5 MB.';
    if (message) {
      setError(message); setFile(null); setPreview(''); event.target.value = ''; return;
    }
    setFile(next); setPreview(URL.createObjectURL(next));
  }

  async function savePhoto(remove = false) {
    if (remove && !(await confirmAction('Remove your current profile picture?', { tone: 'danger', confirmLabel: 'Remove' }))) return;
    if (!remove && !file) return;
    setBusy(remove ? 'remove' : 'upload'); setError(''); onError(''); onMessage('');
    try {
      const user = remove ? await api.deleteProfilePicture() : await api.uploadProfilePicture(file);
      authStorage.updateUser(user);
      setImageUrl(user.profile_picture_url || ''); setFile(null); setPreview(''); setViewerOpen(false);
      if (inputRef.current) inputRef.current.value = '';
      onMessage(remove ? 'Profile picture removed.' : 'Profile picture updated successfully.');
    } catch (err) {
      setError(err.message || 'Unable to update profile picture.');
    } finally { setBusy(''); }
  }

  return <>
    <div className="profile-picture-standalone lecturer-profile-picture-standalone">
      <input ref={inputRef} type="file" hidden accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" onChange={chooseFile} />
      <div className="profile-picture-trigger">
        <button type="button" className="profile-picture-view-button" disabled={Boolean(busy)}
          aria-label={preview || imageUrl ? 'View profile picture' : 'Choose a profile picture'}
          onClick={() => preview || imageUrl ? setViewerOpen(true) : inputRef.current?.click()}>
          <Avatar name={name} imageUrl={preview || imageUrl} className="profile-picture-preview" />
        </button>
        <button type="button" className="profile-picture-camera" aria-label="Choose a new profile picture" disabled={Boolean(busy)}
          aria-invalid={error ? true : undefined} aria-describedby={error ? 'collaborator-profile-picture-error' : undefined}
          onClick={() => inputRef.current?.click()}>
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M8.5 6.5 10 4.75h4l1.5 1.75H18A2.5 2.5 0 0 1 20.5 9v7A2.5 2.5 0 0 1 18 18.5H6A2.5 2.5 0 0 1 3.5 16V9A2.5 2.5 0 0 1 6 6.5h2.5Z" />
            <circle cx="12" cy="12.5" r="3" /><path d="M18.5 2.75v4M16.5 4.75h4" />
          </svg>
        </button>
      </div>
      {file && <span className="profile-picture-hint">{file.name}</span>}
      {error && <small id="collaborator-profile-picture-error" className="field-error" role="alert">{error}</small>}
      <div className="profile-picture-actions">
        {file && <button type="button" className="primary-btn small" disabled={Boolean(busy)} onClick={() => savePhoto()}>{busy === 'upload' ? 'Uploading...' : 'Upload photo'}</button>}
        {imageUrl && <button type="button" className="profile-picture-remove-btn" disabled={Boolean(busy)} onClick={() => savePhoto(true)}>{busy === 'remove' ? 'Removing...' : 'Remove'}</button>}
      </div>
    </div>
    {viewerOpen && <ProfilePictureViewer name={name} imageUrl={preview || imageUrl} onClose={() => setViewerOpen(false)} />}
  </>;
}
