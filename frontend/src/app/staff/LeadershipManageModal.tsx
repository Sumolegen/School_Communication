import React, { useEffect, useState } from 'react';
import { Button } from '@/components/common/Button';
import { FormField } from '@/components/forms/FormField';
import { Modal } from '@/components/modals/Modal';
import { useNotifications } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { staffService } from '@/services/staff.service';
import { RoleCode, StaffMember } from '@/types';

export interface LeadershipSummary {
  id: string;
  userId: string;
  employeeCode: string;
  fullName: string;
  phone?: string;
  email?: string | null;
  designation: string;
  qualification?: string | null;
}

interface Props {
  open: boolean;
  targetRole: 'PRINCIPAL' | 'VICE_PRINCIPAL';
  currentLeader: LeadershipSummary | null;
  onClose: () => void;
  onSuccess: () => Promise<void>;
}

type ModalMode = 'edit' | 'assign_existing' | 'create';

export const LeadershipManageModal: React.FC<Props> = ({
  open,
  targetRole,
  currentLeader,
  onClose,
  onSuccess,
}) => {
  const { showToast } = useNotifications();
  const roleLabel = targetRole === 'PRINCIPAL' ? 'Principal' : 'Vice Principal';

  const [mode, setMode] = useState<ModalMode>(currentLeader ? 'edit' : 'create');
  const [staffOptions, setStaffOptions] = useState<StaffMember[]>([]);
  const [selectedStaffId, setSelectedStaffId] = useState('');
  const [saving, setSaving] = useState(false);

  const [employeeCode, setEmployeeCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [designation, setDesignation] = useState(roleLabel);
  const [qualification, setQualification] = useState('');
  const [pinOrPassword, setPinOrPassword] = useState('');

  useEffect(() => {
    if (!open) return;
    setMode(currentLeader ? 'edit' : 'create');
    if (currentLeader) {
      setEmployeeCode(currentLeader.employeeCode);
      setFullName(currentLeader.fullName);
      setPhone(currentLeader.phone ?? '');
      setEmail(currentLeader.email ?? '');
      setDesignation(currentLeader.designation);
      setQualification(currentLeader.qualification ?? '');
    } else {
      setEmployeeCode('');
      setFullName('');
      setPhone('');
      setEmail('');
      setDesignation(roleLabel);
      setQualification('');
    }
    setPinOrPassword('');

    staffService
      .listStaff({ limit: 100 })
      .then((res) => {
        const eligible = res.items.filter(
          (s) => s.isActive !== false && s.user?.isActive !== false && s.id !== currentLeader?.id,
        );
        setStaffOptions(eligible);
        setSelectedStaffId(eligible[0]?.id ?? '');
      })
      .catch(() => setStaffOptions([]));
  }, [open, currentLeader, roleLabel]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);

    try {
      if (mode === 'edit' && currentLeader) {
        const trimmedCode = employeeCode.trim();
        const trimmedPhone = phone.trim();
        await staffService.updateStaff(currentLeader.id, {
          fullName: fullName.trim(),
          designation: designation.trim(),
          qualification: qualification.trim(),
          email: email.trim(),
          ...(trimmedCode && trimmedCode !== currentLeader.employeeCode ? { employeeCode: trimmedCode } : {}),
          ...(trimmedPhone && trimmedPhone !== (currentLeader.phone ?? '') ? { phone: trimmedPhone } : {}),
        });
        showToast('success', `${roleLabel} details updated.`);
        await onSuccess();
        onClose();
      } else if (mode === 'assign_existing') {
        if (!selectedStaffId) {
          showToast('error', 'Select a staff member to assign.');
          return;
        }
        await staffService.updateStaff(selectedStaffId, {
          roleCode: targetRole as RoleCode,
          designation: designation.trim() || roleLabel,
        });
        showToast('success', `Assigned ${roleLabel} role successfully.`);
        await onSuccess();
        onClose();
      } else {
        const trimmedPin = pinOrPassword.trim();
        if (!trimmedPin || trimmedPin.length < 4) {
          showToast('error', 'Login PIN / Password is required (minimum 4 characters).');
          return;
        }
        await staffService.createStaff({
          fullName: fullName.trim(),
          phone: phone.trim(),
          email: email.trim() || undefined,
          employeeCode: employeeCode.trim(),
          designation: designation.trim() || roleLabel,
          qualification: qualification.trim() || undefined,
          roleCode: targetRole as RoleCode,
          isTeacher: false,
          pinOrPassword: trimmedPin,
        });
        showToast('success', `${roleLabel} created and assigned.`);
        await onSuccess();
        onClose();
      }
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDeactivate = async () => {
    if (!currentLeader || saving) return;
    setSaving(true);
    try {
      await staffService.deleteStaff(currentLeader.id);
      showToast('success', `Removed ${currentLeader.fullName} as ${roleLabel}.`);
      await onSuccess();
      onClose();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} title={`Manage & Assign ${roleLabel}`} onClose={() => !saving && onClose()}>
      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        {currentLeader && (
          <Button
            type="button"
            size="sm"
            variant={mode === 'edit' ? 'primary' : 'outline'}
            onClick={() => setMode('edit')}
          >
            Edit Current {roleLabel}
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant={mode === 'assign_existing' ? 'primary' : 'outline'}
          onClick={() => setMode('assign_existing')}
        >
          Assign Existing Staff
        </Button>
        <Button
          type="button"
          size="sm"
          variant={mode === 'create' ? 'primary' : 'outline'}
          onClick={() => {
            setMode('create');
            if (currentLeader) {
              setEmployeeCode('');
              setFullName('');
              setPhone('');
              setEmail('');
              setDesignation(roleLabel);
              setQualification('');
            }
          }}
        >
          Create New {roleLabel}
        </Button>
      </div>

      <form onSubmit={handleSubmit}>
        {mode === 'assign_existing' ? (
          <>
            <FormField label="Select Staff Member" required>
              <select
                className="select"
                value={selectedStaffId}
                onChange={(e) => setSelectedStaffId(e.target.value)}
                required
              >
                {staffOptions.length === 0 ? (
                  <option value="">No other active staff found</option>
                ) : (
                  staffOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.user.fullName} ({s.employeeCode} — {s.roleCode ?? s.user.role?.code ?? 'STAFF'})
                    </option>
                  ))
                )}
              </select>
            </FormField>
            <FormField label="Designation" required>
              <input
                className="input"
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                required
              />
            </FormField>
          </>
        ) : (
          <>
            <div className="grid-2">
              <FormField label="Employee Code" required>
                <input
                  className="input"
                  value={employeeCode}
                  onChange={(e) => setEmployeeCode(e.target.value)}
                  required
                />
              </FormField>
              <FormField label="Mobile Number" required>
                <input
                  className="input"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  required
                />
              </FormField>
            </div>
            <div className="grid-2">
              <FormField label="Full Name" required>
                <input
                  className="input"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </FormField>
              <FormField label="Email (optional)">
                <input
                  className="input"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </FormField>
            </div>
            <div className="grid-2">
              <FormField label="Designation" required>
                <input
                  className="input"
                  value={designation}
                  onChange={(e) => setDesignation(e.target.value)}
                  required
                />
              </FormField>
              <FormField label="Qualification">
                <input
                  className="input"
                  value={qualification}
                  onChange={(e) => setQualification(e.target.value)}
                />
              </FormField>
            </div>
            {mode === 'create' && (
              <FormField label="Login PIN / Password" required>
                <input
                  className="input"
                  type="password"
                  value={pinOrPassword}
                  onChange={(e) => setPinOrPassword(e.target.value)}
                  placeholder="Enter login PIN or password (min 4 characters)"
                  minLength={4}
                  maxLength={32}
                  required
                />
              </FormField>
            )}
          </>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 12 }}>
          <div>
            {mode === 'edit' && currentLeader && (
              <Button type="button" variant="danger" size="sm" disabled={saving} onClick={handleDeactivate}>
                Remove {roleLabel}
              </Button>
            )}
          </div>
          <Button type="submit" variant="accent" disabled={saving || (mode === 'assign_existing' && !selectedStaffId)}>
            {saving
              ? 'Saving...'
              : mode === 'edit'
                ? 'Save Changes'
                : mode === 'assign_existing'
                  ? `Assign as ${roleLabel}`
                  : `Create ${roleLabel}`}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
