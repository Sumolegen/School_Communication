import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, Lock, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { PasswordInput } from '@/components/forms/PasswordInput';
import { ROUTES, UI_STRINGS } from '@/constants';
import { useAuth, useNotifications } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { applySchoolTheme } from '@/utils';

export const SignUpPage: React.FC = () => {
  const { isAuthenticated, signupSchool } = useAuth();
  const { showToast } = useNotifications();
  const navigate = useNavigate();

  const [signupType, setSignupType] = useState<'SCHOOL' | 'INFO'>('SCHOOL');

  // School fields
  const [schoolName, setSchoolName] = useState('');
  const [newSchoolCode, setNewSchoolCode] = useState('');
  const [adminFullName, setAdminFullName] = useState('');
  const [adminPhone, setAdminPhone] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [confirmAdminPassword, setConfirmAdminPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isAuthenticated) {
      navigate(ROUTES.DASHBOARD, { replace: true });
    }
  }, [isAuthenticated, navigate]);

  useEffect(() => {
    applySchoolTheme('#0F294A', '#D97706');
  }, []);

  const handleSchoolSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (adminPassword !== confirmAdminPassword) {
      setError('Password confirmation does not match.');
      return;
    }

    setSubmitting(true);
    try {
      await signupSchool({
        schoolName: schoolName.trim(),
        schoolCode: newSchoolCode.trim().toUpperCase(),
        adminFullName: adminFullName.trim(),
        adminPhone: adminPhone.trim(),
        adminEmail: adminEmail.trim() || undefined,
        adminPassword,
      });
      showToast('success', 'School registered successfully! Welcome Admin.');
      navigate(ROUTES.DASHBOARD, { replace: true });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to register school. Please check the details.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        height: '100vh',
        minHeight: '100vh',
        maxHeight: '100vh',
        background: 'linear-gradient(135deg, var(--brand-primary) 0%, #1e3a5f 60%, var(--bg-page) 60%)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '12px 16px',
        boxSizing: 'border-box',
        overflowY: 'auto',
      }}
    >
      <div
        className="card"
        style={{
          width: '100%',
          maxWidth: 680,
          padding: '20px 24px',
          boxShadow: 'var(--shadow-lg)',
          boxSizing: 'border-box',
          margin: 'auto',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <img
            src="/default-school-logo.svg"
            alt={UI_STRINGS.en.appName}
            style={{ width: 42, height: 42, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }}
          />
          <div style={{ minWidth: 0 }}>
            <h1
              style={{
                margin: 0,
                fontSize: '1.15rem',
                fontWeight: 700,
                color: 'var(--brand-primary)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {signupType === 'SCHOOL' ? (schoolName || 'Register New School') : 'Parent & Teacher Account Policy'}
            </h1>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              {signupType === 'SCHOOL'
                ? 'Onboard your school as Principal / School Administrator'
                : 'Usernames and PINs for Parents and Teachers are issued exclusively by School Admin'}
            </div>
          </div>
        </div>

        {/* Tab switch */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <button
            type="button"
            className={`btn ${signupType === 'SCHOOL' ? 'btn-primary' : 'btn-outline'}`}
            style={{
              flex: 1,
              padding: '6px 12px',
              fontSize: '0.84rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
            onClick={() => {
              setSignupType('SCHOOL');
              setError(null);
            }}
          >
            <Building2 size={15} /> Register School (Admin)
          </button>
          <button
            type="button"
            className={`btn ${signupType === 'INFO' ? 'btn-primary' : 'btn-outline'}`}
            style={{
              flex: 1,
              padding: '6px 12px',
              fontSize: '0.84rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
            onClick={() => {
              setSignupType('INFO');
              setError(null);
            }}
          >
            <Lock size={15} /> Parent / Teacher Login Info
          </button>
        </div>

        {/* Error notice */}
        {error && (
          <div
            style={{
              background: 'var(--danger-bg)',
              color: 'var(--danger-text)',
              padding: '6px 10px',
              borderRadius: 'var(--radius-sm)',
              fontSize: '0.8rem',
              marginBottom: 10,
            }}
          >
            {error}
          </div>
        )}

        {/* Form Content */}
        {signupType === 'INFO' ? (
          <div
            style={{
              padding: '18px 16px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-color)',
              background: 'var(--bg-muted)',
              textAlign: 'center',
            }}
          >
            <Lock size={28} color="var(--brand-accent)" style={{ marginBottom: 8 }} />
            <h3 style={{ margin: '0 0 8px', fontSize: '1rem', color: 'var(--brand-primary)' }}>
              Admin-Managed Parent & Teacher Accounts
            </h3>
            <p style={{ margin: '0 0 14px', fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Self-registration for Parents and Teachers is disabled. Only your School Principal / School Admin can
              create your username and PIN. Please contact your school office to get your registered mobile number and
              PIN, then sign in below.
            </p>
            <Button type="button" variant="accent" onClick={() => navigate(ROUTES.LOGIN)}>
              Go to Sign In
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSchoolSubmit}>
            <div className="signup-grid">
              {/* Row 1 - Left: School Name */}
              <div className="signup-field">
                <label className="signup-label">
                  <span>School Name <span style={{ color: 'var(--danger-text)' }}>*</span></span>
                </label>
                <input
                  className="signup-input"
                  value={schoolName}
                  onChange={(e) => setSchoolName(e.target.value)}
                  placeholder="e.g. Oakridge High School"
                  required
                />
              </div>

              {/* Row 1 - Right: Desired School Code */}
              <div className="signup-field">
                <label className="signup-label">
                  <span>Desired Code <span style={{ color: 'var(--danger-text)' }}>*</span></span>
                </label>
                <input
                  className="signup-input"
                  value={newSchoolCode}
                  onChange={(e) => setNewSchoolCode(e.target.value.toUpperCase())}
                  placeholder="e.g. OAKRIDGE01"
                  required
                />
              </div>

              {/* Row 2 - Left: Admin Full Name */}
              <div className="signup-field">
                <label className="signup-label">
                  <span>Admin Full Name <span style={{ color: 'var(--danger-text)' }}>*</span></span>
                </label>
                <input
                  className="signup-input"
                  value={adminFullName}
                  onChange={(e) => setAdminFullName(e.target.value)}
                  placeholder="e.g. Dr. Rajesh Kumar"
                  required
                />
              </div>

              {/* Row 2 - Right: Admin Mobile */}
              <div className="signup-field">
                <label className="signup-label">
                  <span>Admin Mobile <span style={{ color: 'var(--danger-text)' }}>*</span></span>
                </label>
                <input
                  className="signup-input"
                  value={adminPhone}
                  onChange={(e) => setAdminPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                  required
                />
              </div>

              {/* Row 3 - Left: Admin Email */}
              <div className="signup-field">
                <label className="signup-label">
                  <span>Admin Email (Optional)</span>
                </label>
                <input
                  className="signup-input"
                  type="email"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="admin@school.edu"
                />
              </div>

              {/* Row 3 - Right: Admin Password & Confirm */}
              <div className="signup-field">
                <label className="signup-label">
                  <span>Admin Password (Min 4) <span style={{ color: 'var(--danger-text)' }}>*</span></span>
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <PasswordInput
                    className="signup-input"
                    iconSize={15}
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Password"
                    required
                  />
                  <PasswordInput
                    className="signup-input"
                    iconSize={15}
                    value={confirmAdminPassword}
                    onChange={(e) => setConfirmAdminPassword(e.target.value)}
                    placeholder="Confirm"
                    required
                  />
                </div>
              </div>
            </div>

            <Button
              type="submit"
              variant="accent"
              style={{ width: '100%', marginTop: 12, padding: '8px 16px', fontSize: '0.88rem' }}
              disabled={submitting}
            >
              <Building2 size={16} />
              {submitting ? 'Registering School...' : 'Register School & Sign In'}
            </Button>
          </form>
        )}

        {/* Footer */}
        <div
          style={{
            marginTop: 12,
            paddingTop: 10,
            borderTop: '1px solid var(--border-color)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '0.82rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)' }}>
            <span>Already have an account?</span>
            <button
              type="button"
              className="btn btn-outline"
              style={{ padding: '3px 10px', fontSize: '0.8rem', height: 28 }}
              onClick={() => navigate(ROUTES.LOGIN)}
            >
              Sign In
            </button>
          </div>

          <div
            style={{
              fontSize: '0.74rem',
              color: 'var(--text-muted)',
              display: 'flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <ShieldCheck size={14} color="var(--brand-accent)" />
            <span>Encrypted & Multi-tenant</span>
          </div>
        </div>
      </div>
    </div>
  );
};
