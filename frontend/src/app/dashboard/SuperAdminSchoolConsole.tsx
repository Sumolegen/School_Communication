import React, { useEffect, useState } from 'react';
import { Plus, Settings } from 'lucide-react';
import { StatusPill } from '@/components/common/StatusPill';
import { Button } from '@/components/common/Button';
import { FileUploader } from '@/components/forms/FileUploader';
import { FormField } from '@/components/forms/FormField';
import { Modal } from '@/components/modals/Modal';
import { DataTable } from '@/components/tables/DataTable';
import { useAuth, useNotifications } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { schoolService } from '@/services/school.service';
import { SchoolConfig, SubscriptionStatus } from '@/types';

interface Props {
  schools: SchoolConfig[];
  onRefresh: () => Promise<void>;
}

export const SuperAdminSchoolConsole: React.FC<Props> = ({ schools, onRefresh }) => {
  const { school: activeSchool, setSchoolConfig } = useAuth();
  const { showToast } = useNotifications();
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [schoolCode, setSchoolCode] = useState('');
  const [name, setName] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#0F294A');
  const [accentColor, setAccentColor] = useState('#D97706');
  const [contactPhone, setContactPhone] = useState('');
  const [adminFullName, setAdminFullName] = useState('');
  const [adminPhone, setAdminPhone] = useState('');
  const [adminPassword, setAdminPassword] = useState('Admin@123');

  const [selectedSchoolId, setSelectedSchoolId] = useState<string>(schools[0]?.id ?? '');
  const [brandPrimaryColor, setBrandPrimaryColor] = useState('#0F294A');
  const [brandAccentColor, setBrandAccentColor] = useState('#D97706');
  const [brandContactPhone, setBrandContactPhone] = useState('');
  const [broadcastOnly, setBroadcastOnly] = useState(false);
  const [startHour, setStartHour] = useState('');
  const [endHour, setEndHour] = useState('');
  const [teacherCircularPerm, setTeacherCircularPerm] = useState(false);
  const [savingBranding, setSavingBranding] = useState(false);

  const selectedSchool = schools.find((s) => s.id === selectedSchoolId) ?? schools[0];

  useEffect(() => {
    if (!selectedSchoolId && schools[0]?.id) {
      setSelectedSchoolId(schools[0].id);
    }
  }, [schools, selectedSchoolId]);

  useEffect(() => {
    if (!selectedSchool) return;
    setBrandPrimaryColor(selectedSchool.primaryColor ?? '#0F294A');
    setBrandAccentColor(selectedSchool.accentColor ?? '#D97706');
    setBrandContactPhone(selectedSchool.contactPhone ?? '');
    setBroadcastOnly(selectedSchool.messagingBroadcastOnly ?? false);
    setStartHour(
      selectedSchool.messagingStartHour !== null && selectedSchool.messagingStartHour !== undefined
        ? String(selectedSchool.messagingStartHour)
        : '',
    );
    setEndHour(
      selectedSchool.messagingEndHour !== null && selectedSchool.messagingEndHour !== undefined
        ? String(selectedSchool.messagingEndHour)
        : '',
    );

    if (selectedSchool.id) {
      schoolService
        .listSchoolOverrides(selectedSchool.id)
        .then((overrides) => {
          const circ = overrides.find(
            (o) => o.role.code === 'TEACHER' && o.permission.code === 'CIRCULAR_PUBLISH',
          );
          setTeacherCircularPerm(Boolean(circ?.granted));
        })
        .catch(() => setTeacherCircularPerm(false));
    }
  }, [selectedSchool]);

  const handleSaveSchoolBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchool?.id) return;
    setSavingBranding(true);
    try {
      const updated = await schoolService.updateSchool(selectedSchool.id, {
        primaryColor: brandPrimaryColor,
        accentColor: brandAccentColor,
        contactPhone: brandContactPhone || undefined,
        messagingBroadcastOnly: broadcastOnly,
        messagingStartHour: startHour.trim() === '' ? null : Number(startHour),
        messagingEndHour: endHour.trim() === '' ? null : Number(endHour),
      });
      if (activeSchool?.id === updated.id) {
        setSchoolConfig(updated);
      }
      showToast('success', 'School branding & messaging controls updated.');
      await onRefresh();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    } finally {
      setSavingBranding(false);
    }
  };

  const handleToggleTeacherCircular = async () => {
    if (!selectedSchool?.id) return;
    try {
      await schoolService.upsertPermissionOverride(
        {
          roleCode: 'TEACHER',
          permissionCode: 'CIRCULAR_PUBLISH',
          granted: !teacherCircularPerm,
        },
        selectedSchool.id,
      );
      setTeacherCircularPerm(!teacherCircularPerm);
      showToast('success', 'Teacher circular publishing permission updated.');
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const handleOnboard = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await schoolService.createSchool({
        schoolCode,
        name,
        primaryColor,
        accentColor,
        contactPhone: contactPhone || undefined,
        adminFullName: adminFullName || undefined,
        adminPhone: adminPhone || undefined,
        adminPassword: adminPassword || undefined,
      });
      showToast('success', 'School onboarded successfully.');
      setModalOpen(false);
      setSchoolCode('');
      setName('');
      setAdminFullName('');
      setAdminPhone('');
      await onRefresh();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSubscriptionChange = async (school: SchoolConfig, status: SubscriptionStatus) => {
    if (!school.id) return;
    try {
      await schoolService.updateSchool(school.id, { subscriptionStatus: status });
      showToast('success', `${school.name} subscription updated to ${status}.`);
      await onRefresh();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  return (
    <div style={{ marginTop: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <h2 style={{ margin: 0, fontSize: '1.15rem', color: 'var(--brand-primary)' }}>
          Multi-Tenant Schools & Subscriptions
        </h2>
        <Button variant="accent" onClick={() => setModalOpen(true)}>
          <Plus size={16} /> Onboard School
        </Button>
      </div>

      <DataTable
        rows={schools}
        rowKey={(s) => s.id ?? s.schoolCode ?? s.name}
        columns={[
          { key: 'code', header: 'Code', render: (s) => <strong>{s.schoolCode}</strong> },
          { key: 'name', header: 'School Name', render: (s) => s.name },
          {
            key: 'theme',
            header: 'Branding',
            render: (s) => (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ width: 14, height: 14, borderRadius: 4, background: s.primaryColor, display: 'inline-block' }} />
                <span style={{ width: 14, height: 14, borderRadius: 4, background: s.accentColor, display: 'inline-block' }} />
              </div>
            ),
          },
          { key: 'students', header: 'Students', render: (s) => s._count?.students ?? 0 },
          { key: 'status', header: 'Subscription', render: (s) => <StatusPill status={s.subscriptionStatus} /> },
          {
            key: 'action',
            header: 'Update Status',
            render: (s) => (
              <select
                className="select"
                style={{ width: 'auto', padding: '5px 8px', fontSize: '0.82rem' }}
                value={s.subscriptionStatus}
                onChange={(e) => handleSubscriptionChange(s, e.target.value as SubscriptionStatus)}
              >
                <option value="ACTIVE">ACTIVE</option>
                <option value="TRIAL">TRIAL</option>
                <option value="EXPIRED">EXPIRED</option>
                <option value="SUSPENDED">SUSPENDED</option>
              </select>
            ),
          },
        ]}
      />

      {selectedSchool && (
        <form className="card" style={{ marginTop: 20 }} onSubmit={handleSaveSchoolBranding}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Settings size={18} color="var(--brand-primary)" />
              <h3 style={{ margin: 0, fontSize: '1.02rem', color: 'var(--brand-primary)' }}>
                White-Label Branding &amp; Messaging Controls
              </h3>
            </div>
            <select
              aria-label="Select School for Branding"
              className="select"
              style={{ width: 'auto', minWidth: 240 }}
              value={selectedSchool.id ?? ''}
              onChange={(e) => setSelectedSchoolId(e.target.value)}
            >
              {schools.map((sc) => (
                <option key={sc.id ?? sc.schoolCode ?? sc.name} value={sc.id ?? ''}>
                  {sc.name} ({sc.schoolCode})
                </option>
              ))}
            </select>
          </div>
          <div className="grid-2">
            <FormField label="Primary Theme Color">
              <input className="input" type="color" value={brandPrimaryColor} onChange={(e) => setBrandPrimaryColor(e.target.value)} />
            </FormField>
            <FormField label="Accent Theme Color">
              <input className="input" type="color" value={brandAccentColor} onChange={(e) => setBrandAccentColor(e.target.value)} />
            </FormField>
          </div>
          <FormField label="School Logo Upload">
            <FileUploader
              category="LOGO"
              schoolId={selectedSchool.id ?? undefined}
              accept="image/jpeg,image/png,image/webp"
              label="Upload School Logo"
              onUploaded={async (file) => {
                if (!selectedSchool.id) return;
                const updated = await schoolService.updateSchool(selectedSchool.id, { logoUrl: file.publicUrl });
                if (activeSchool?.id === updated.id) {
                  setSchoolConfig(updated);
                }
                showToast('success', 'School logo updated.');
                await onRefresh();
              }}
            />
          </FormField>
          <FormField label="Office Contact Phone">
            <input className="input" value={brandContactPhone} onChange={(e) => setBrandContactPhone(e.target.value)} />
          </FormField>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <input
              id="superadmin-broadcast-mode"
              type="checkbox"
              checked={broadcastOnly}
              onChange={(e) => setBroadcastOnly(e.target.checked)}
            />
            <label htmlFor="superadmin-broadcast-mode" style={{ fontSize: '0.88rem', fontWeight: 600 }}>
              One-Way Broadcast Mode (disable parent replies)
            </label>
          </div>
          <div className="grid-2">
            <FormField label="Messaging Start Hour (0-23)">
              <input className="input" type="number" min={0} max={23} value={startHour} onChange={(e) => setStartHour(e.target.value)} />
            </FormField>
            <FormField label="Messaging End Hour (0-23)">
              <input className="input" type="number" min={0} max={23} value={endHour} onChange={(e) => setEndHour(e.target.value)} />
            </FormField>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginTop: 8 }}>
            <Button type="button" variant="outline" size="sm" onClick={handleToggleTeacherCircular}>
              Teacher Circulars: {teacherCircularPerm ? 'Allowed' : 'Restricted'}
            </Button>
            <Button type="submit" variant="accent" disabled={savingBranding}>
              {savingBranding ? 'Saving...' : 'Save School Settings'}
            </Button>
          </div>
        </form>
      )}

      <Modal open={modalOpen} title="Onboard New School" onClose={() => setModalOpen(false)}>
        <form onSubmit={handleOnboard}>
          <div className="grid-2">
            <FormField label="School Code" required>
              <input className="input" value={schoolCode} onChange={(e) => setSchoolCode(e.target.value.toUpperCase())} required />
            </FormField>
            <FormField label="School Name" required>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
            </FormField>
          </div>
          <div className="grid-2">
            <FormField label="Primary Color">
              <input className="input" type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} />
            </FormField>
            <FormField label="Accent Color">
              <input className="input" type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} />
            </FormField>
          </div>
          <FormField label="Office Phone">
            <input className="input" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} />
          </FormField>
          <div className="grid-2">
            <FormField label="Initial School Admin Name">
              <input className="input" value={adminFullName} onChange={(e) => setAdminFullName(e.target.value)} />
            </FormField>
            <FormField label="Admin Mobile Number">
              <input className="input" value={adminPhone} onChange={(e) => setAdminPhone(e.target.value)} />
            </FormField>
          </div>
          <FormField label="Initial Admin Password">
            <input className="input" value={adminPassword} onChange={(e) => setAdminPassword(e.target.value)} />
          </FormField>
          <Button type="submit" variant="accent" disabled={saving}>
            {saving ? 'Onboarding...' : 'Create School'}
          </Button>
        </form>
      </Modal>
    </div>
  );
};
