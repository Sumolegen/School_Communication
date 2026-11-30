import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, GraduationCap, ShieldCheck, UserCheck, UserPlus, Users } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { ROUTES, UI_STRINGS } from '@/constants';
import { useAuth, useNotifications } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { schoolService } from '@/services/school.service';
import { RoleCode } from '@/types';
import { applySchoolTheme } from '@/utils';

export const SignUpPage: React.FC = () => {
  const { isAuthenticated, signupUser, signupSchool } = useAuth();
  const { showToast } = useNotifications();
  const navigate = useNavigate();

  const [signupType, setSignupType] = useState<'MEMBER' | 'SCHOOL'>('MEMBER');

  // Member fields
  const [schoolCode, setSchoolCode] = useState('DEMO01');
  const [roleCode, setRoleCode] = useState<RoleCode>('PARENT');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [pinOrPassword, setPinOrPassword] = useState('');
  const [confirmPin, setConfirmPin] = useState('');

  // School fields
  const [schoolName, setSchoolName] = useState('');
  const [newSchoolCode, setNewSchoolCode] = useState('');
  const [adminFullName, setAdminFullName] = useState('');
  const [adminPhone, setAdminPhone] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [confirmAdminPassword, setConfirmAdminPassword] = useState('');

  const [schoolPreview, setSchoolPreview] = useState<{ name: string; logoUrl?: string | null }>({
    name: UI_STRINGS.en.appName,
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isAuthenticated) {
      navigate(ROUTES.DASHBOARD, { replace: true });
    }
  }, [isAuthenticated, navigate]);

  const loadSchoolBranding = async (code: string) => {
    const trimmed = code.trim().toUpperCase();
    if (!trimmed) {
      applySchoolTheme('#0F294A', '#D97706');
      setSchoolPreview({ name: UI_STRINGS.en.appName });
      return;
    }
    try {
      const cfg = await schoolService.getPublicConfig(trimmed);
      setSchoolPreview({ name: cfg.name, logoUrl: cfg.logoUrl });
      applySchoolTheme(cfg.primaryColor, cfg.accentColor);
    } catch {
      // Keep fallback
    }
  };

  useEffect(() => {
    if (signupType === 'MEMBER') {
      void loadSchoolBranding(schoolCode);
    } else {
      applySchoolTheme('#0F294A', '#D97706');
      setSchoolPreview({ name: schoolName.trim() || UI_STRINGS.en.appName });
    }
  }, [schoolCode, signupType, schoolName]);

  const handleMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (pinOrPassword !== confirmPin) {
      setError('PIN / Password confirmation does not match.');
      return;
    }

    setSubmitting(true);
    try {
      await signupUser({
        schoolCode: schoolCode.trim().toUpperCase(),
        roleCode,
        fullName: fullName.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        pinOrPassword,
      });
      showToast('success', 'Account created successfully! Welcome to your school portal.');
      navigate(ROUTES.DASHBOARD, { replace: true });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to create account. Please check the details.'));
    } finally {
      setSubmitting(false);
    }
  };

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
<<<<<<< HEAD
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
=======
        padding: 20,
      }}
    >
      <div className="card" style={{ width: '100%', maxWidth: 460, padding: 28, boxShadow: 'var(--shadow-lg)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 18 }}>
>>>>>>> origin/sumathi
          <img
            src={schoolPreview.logoUrl || '/default-school-logo.svg'}
            alt={schoolPreview.name}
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
              {signupType === 'MEMBER' ? schoolPreview.name : (schoolName || 'Register New School')}
            </h1>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              Create your account to get started
            </div>
          </div>
        </div>

        {/* Tab switch */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <button
            type="button"
            className={`btn ${signupType === 'MEMBER' ? 'btn-primary' : 'btn-outline'}`}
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
              setSignupType('MEMBER');
              setError(null);
            }}
          >
            <Users size={15} /> Join School (Member)
          </button>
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
            <Building2 size={15} /> Register School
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
        {signupType === 'MEMBER' ? (
          <form onSubmit={handleMemberSubmit}>
            <div className="signup-grid">
              {/* Row 1 - Left: School Code */}
              <div className="signup-field">
                <label className="signup-label">
                  <span>School Code <span style={{ color: 'var(--danger-text)' }}>*</span></span>
                </label>
                <input
                  className="signup-input"
                  value={schoolCode}
                  onChange={(e) => setSchoolCode(e.target.value.toUpperCase())}
                  placeholder="e.g. DEMO01"
                  required
                />
              </div>

              {/* Row 1 - Right: Role Pills */}
              <div className="signup-field">
                <label className="signup-label">
                  <span>Registering As <span style={{ color: 'var(--danger-text)' }}>*</span></span>
                </label>
                <div style={{ display: 'flex', gap: 6, height: 36 }}>
                  {[
                    { code: 'PARENT' as RoleCode, label: 'Parent', icon: Users },
                    { code: 'STUDENT' as RoleCode, label: 'Student', icon: GraduationCap },
                    { code: 'TEACHER' as RoleCode, label: 'Teacher', icon: UserCheck },
                  ].map(({ code, label, icon: Icon }) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setRoleCode(code)}
                      style={{
                        flex: 1,
                        padding: '4px 6px',
                        fontSize: '0.78rem',
                        borderRadius: 'var(--radius-sm)',
                        border: roleCode === code ? '2px solid var(--brand-accent)' : '1px solid var(--border-color)',
                        background: roleCode === code ? 'rgba(217, 119, 6, 0.08)' : 'transparent',
                        color: roleCode === code ? 'var(--brand-accent)' : 'var(--text-primary)',
                        fontWeight: roleCode === code ? 600 : 400,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 4,
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <Icon size={14} />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Row 2 - Left: Full Name */}
              <div className="signup-field">
                <label className="signup-label">
                  <span>Full Name <span style={{ color: 'var(--danger-text)' }}>*</span></span>
                </label>
                <input
                  className="signup-input"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                  required
                />
              </div>

              {/* Row 2 - Right: Mobile Number */}
              <div className="signup-field">
                <label className="signup-label">
                  <span>Mobile Number <span style={{ color: 'var(--danger-text)' }}>*</span></span>
                </label>
                <input
                  className="signup-input"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit mobile number"
                  required
                />
              </div>

              {/* Row 3 - Left: Email */}
              <div className="signup-field">
                <label className="signup-label">
                  <span>Email (Optional)</span>
                </label>
                <input
                  className="signup-input"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                />
              </div>

              {/* Row 3 - Right: PIN & Confirm PIN */}
              <div className="signup-field">
                <label className="signup-label">
                  <span>PIN / Password (Min 4) <span style={{ color: 'var(--danger-text)' }}>*</span></span>
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <input
                    className="signup-input"
                    type="password"
                    value={pinOrPassword}
                    onChange={(e) => setPinOrPassword(e.target.value)}
                    placeholder="PIN / Password"
                    required
                  />
                  <input
                    className="signup-input"
                    type="password"
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(e.target.value)}
                    placeholder="Confirm PIN"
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
              <UserPlus size={16} />
              {submitting ? 'Creating account...' : 'Create Account & Sign In'}
            </Button>
          </form>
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
                  <input
                    className="signup-input"
                    type="password"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Password"
                    required
                  />
                  <input
                    className="signup-input"
                    type="password"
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
