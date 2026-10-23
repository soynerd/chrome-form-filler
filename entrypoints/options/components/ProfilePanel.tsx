import { useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { makeId, parsePartialDateInput } from '../../../lib/shared/normalize';
import type { Address, EducationRecord, EmploymentRecord, PartialDate, Profile } from '../../../lib/shared/schemas';
import { sendAdminMessage } from '../../../lib/ui/rpc';

interface Props {
  initialProfile: Profile;
  onSaved: (profile: Profile) => void;
  onNotify: (kind: 'success' | 'danger', text: string) => void;
}

function formatDateInput(d?: PartialDate): string {
  if (!d) return '';
  if (d.year && d.month && d.day) return `${d.year}-${d.month.padStart(2, '0')}-${d.day.padStart(2, '0')}`;
  if (d.year && d.month) return `${d.year}-${d.month.padStart(2, '0')}`;
  if (d.year) return d.year;
  return d.raw ?? '';
}

function emptyAddress(): Address {
  return { fullName: '', line1: '', line2: '', city: '', state: '', postalCode: '', country: '' };
}

export function ProfilePanel({ initialProfile, onSaved, onNotify }: Props) {
  const [profile, setProfile] = useState<Profile>(initialProfile);
  const [skillsText, setSkillsText] = useState(initialProfile.professional.skills.join(', '));
  const [langsText, setLangsText] = useState(initialProfile.professional.languages.join(', '));
  const [showShipping, setShowShipping] = useState(Boolean(initialProfile.shippingAddress?.line1));
  const [showBilling, setShowBilling] = useState(Boolean(initialProfile.billingAddress?.line1));
  const [showReference, setShowReference] = useState(Boolean(initialProfile.reference?.name || initialProfile.reference?.email));
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      const next: Profile = {
        ...profile,
        professional: {
          ...profile.professional,
          skills: skillsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 100),
          languages: langsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 40),
        },
      };
      const res = await sendAdminMessage<{ ok: boolean; profile?: Profile; error?: string }>({
        type: 'admin:update-profile',
        profile: next,
      });
      if (!res?.ok || !res.profile) {
        onNotify('danger', res?.error ?? 'Could not save profile.');
        return;
      }
      setProfile(res.profile);
      onSaved(res.profile);
      onNotify('success', 'Profile saved locally.');
    } finally {
      setSaving(false);
    }
  };

  const addEducation = () => {
    const rec: EducationRecord = {
      id: makeId('edu'),
      school: '',
      degree: '',
      fieldOfStudy: '',
      location: '',
      isCurrent: false,
      gpa: '',
      description: '',
    };
    setProfile((p) => ({ ...p, education: [...p.education, rec] }));
  };

  const updateEducation = (id: string, patch: Partial<EducationRecord>) => {
    setProfile((p) => ({
      ...p,
      education: p.education.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    }));
  };

  const addEmployment = () => {
    const rec: EmploymentRecord = {
      id: makeId('emp'),
      employer: '',
      title: '',
      location: '',
      employmentType: '',
      isCurrent: false,
      description: '',
    };
    setProfile((p) => ({ ...p, employment: [...p.employment, rec] }));
  };

  const updateEmployment = (id: string, patch: Partial<EmploymentRecord>) => {
    setProfile((p) => ({
      ...p,
      employment: p.employment.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    }));
  };

  return (
    <div>
      <div className="opt-page-header">
        <div>
          <h2>Profile</h2>
          <p>
            One reusable profile. Missing dates, surnames, or country codes are never guessed.
            Unicode and leading zeros are preserved.
          </p>
        </div>
        <button className="ff-btn ff-btn-primary" disabled={saving} onClick={handleSave} data-testid="btn-save-profile">
          <Save size={14} /> {saving ? 'Saving…' : 'Save profile'}
        </button>
      </div>

      <div className="ff-alert ff-alert-info" style={{ marginBottom: 16 }}>
        <span>
          <strong>Storage notice:</strong> Local profile records rely on your browser profile and
          device security. Only exported backup files are encrypted.
        </span>
      </div>

      {/* Contact Details */}
      <div className="opt-card">
        <h3>Contact Details</h3>
        <p className="opt-card-desc">Personal identity used across job applications and everyday forms.</p>
        <div className="opt-grid-2">
          <div className="opt-field">
            <label htmlFor="p-fullname">Full Name</label>
            <input
              id="p-fullname"
              className="ff-input"
              value={profile.contact.fullName}
              onChange={(e) => setProfile({ ...profile, contact: { ...profile.contact, fullName: e.target.value } })}
            />
          </div>
          <div className="opt-field">
            <label htmlFor="p-preferred">Preferred Name</label>
            <input
              id="p-preferred"
              className="ff-input"
              value={profile.contact.preferredName}
              onChange={(e) => setProfile({ ...profile, contact: { ...profile.contact, preferredName: e.target.value } })}
            />
          </div>
          <div className="opt-field">
            <label htmlFor="p-first">First Name</label>
            <input
              id="p-first"
              className="ff-input"
              value={profile.contact.firstName}
              onChange={(e) => setProfile({ ...profile, contact: { ...profile.contact, firstName: e.target.value } })}
            />
          </div>
          <div className="opt-field">
            <label htmlFor="p-last">Last Name</label>
            <input
              id="p-last"
              className="ff-input"
              value={profile.contact.lastName}
              onChange={(e) => setProfile({ ...profile, contact: { ...profile.contact, lastName: e.target.value } })}
            />
          </div>
          <div className="opt-field">
            <label htmlFor="p-middle">Middle Name</label>
            <input
              id="p-middle"
              className="ff-input"
              value={profile.contact.middleName}
              onChange={(e) => setProfile({ ...profile, contact: { ...profile.contact, middleName: e.target.value } })}
            />
          </div>
          <div className="opt-field">
            <label htmlFor="p-email">Email</label>
            <input
              id="p-email"
              type="email"
              className="ff-input"
              value={profile.contact.email}
              onChange={(e) => setProfile({ ...profile, contact: { ...profile.contact, email: e.target.value } })}
            />
          </div>
          <div className="opt-field">
            <label htmlFor="p-cc">Phone Country Code</label>
            <input
              id="p-cc"
              className="ff-input"
              placeholder="+1"
              value={profile.contact.phoneCountryCode}
              onChange={(e) => setProfile({ ...profile, contact: { ...profile.contact, phoneCountryCode: e.target.value } })}
            />
          </div>
          <div className="opt-field">
            <label htmlFor="p-phone">Phone Number</label>
            <input
              id="p-phone"
              type="tel"
              className="ff-input"
              value={profile.contact.phone}
              onChange={(e) => setProfile({ ...profile, contact: { ...profile.contact, phone: e.target.value } })}
            />
          </div>
        </div>
      </div>

      {/* Home Address */}
      <div className="opt-card">
        <h3>Home Address</h3>
        <p className="opt-card-desc">Kept strictly separate from shipping and billing addresses.</p>
        <div className="opt-grid-2">
          <div className="opt-field">
            <label htmlFor="a-l1">Address Line 1</label>
            <input id="a-l1" className="ff-input" value={profile.address.line1} onChange={(e) => setProfile({ ...profile, address: { ...profile.address, line1: e.target.value } })} />
          </div>
          <div className="opt-field">
            <label htmlFor="a-l2">Address Line 2</label>
            <input id="a-l2" className="ff-input" value={profile.address.line2} onChange={(e) => setProfile({ ...profile, address: { ...profile.address, line2: e.target.value } })} />
          </div>
          <div className="opt-field">
            <label htmlFor="a-city">City</label>
            <input id="a-city" className="ff-input" value={profile.address.city} onChange={(e) => setProfile({ ...profile, address: { ...profile.address, city: e.target.value } })} />
          </div>
          <div className="opt-field">
            <label htmlFor="a-state">State / Province</label>
            <input id="a-state" className="ff-input" value={profile.address.state} onChange={(e) => setProfile({ ...profile, address: { ...profile.address, state: e.target.value } })} />
          </div>
          <div className="opt-field">
            <label htmlFor="a-zip">Postal / ZIP Code</label>
            <input id="a-zip" className="ff-input" value={profile.address.postalCode} onChange={(e) => setProfile({ ...profile, address: { ...profile.address, postalCode: e.target.value } })} />
          </div>
          <div className="opt-field">
            <label htmlFor="a-country">Country</label>
            <input id="a-country" className="ff-input" value={profile.address.country} onChange={(e) => setProfile({ ...profile, address: { ...profile.address, country: e.target.value } })} />
          </div>
        </div>

        <div className="opt-row-actions" style={{ marginTop: 14 }}>
          <button
            className="ff-btn ff-btn-sm"
            type="button"
            onClick={() => {
              setShowShipping(!showShipping);
              if (!profile.shippingAddress) setProfile({ ...profile, shippingAddress: emptyAddress() });
            }}
          >
            {showShipping ? 'Hide shipping address' : 'Add separate shipping address'}
          </button>
          <button
            className="ff-btn ff-btn-sm"
            type="button"
            onClick={() => {
              setShowBilling(!showBilling);
              if (!profile.billingAddress) setProfile({ ...profile, billingAddress: emptyAddress() });
            }}
          >
            {showBilling ? 'Hide billing address' : 'Add separate billing address'}
          </button>
        </div>

        {showShipping && (
          <div className="opt-subcard">
            <strong style={{ fontSize: 13 }}>Shipping Address (isolated)</strong>
            <div className="opt-grid-2" style={{ marginTop: 10 }}>
              <div className="opt-field">
                <label>Recipient Name</label>
                <input className="ff-input" value={profile.shippingAddress?.fullName ?? ''} onChange={(e) => setProfile({ ...profile, shippingAddress: { ...(profile.shippingAddress ?? emptyAddress()), fullName: e.target.value } })} />
              </div>
              <div className="opt-field">
                <label>Street Address</label>
                <input className="ff-input" value={profile.shippingAddress?.line1 ?? ''} onChange={(e) => setProfile({ ...profile, shippingAddress: { ...(profile.shippingAddress ?? emptyAddress()), line1: e.target.value } })} />
              </div>
              <div className="opt-field">
                <label>City</label>
                <input className="ff-input" value={profile.shippingAddress?.city ?? ''} onChange={(e) => setProfile({ ...profile, shippingAddress: { ...(profile.shippingAddress ?? emptyAddress()), city: e.target.value } })} />
              </div>
              <div className="opt-field">
                <label>State / Postal Code</label>
                <input className="ff-input" value={profile.shippingAddress?.postalCode ?? ''} onChange={(e) => setProfile({ ...profile, shippingAddress: { ...(profile.shippingAddress ?? emptyAddress()), postalCode: e.target.value } })} />
              </div>
              <div className="opt-field">
                <label>Country</label>
                <input className="ff-input" value={profile.shippingAddress?.country ?? ''} onChange={(e) => setProfile({ ...profile, shippingAddress: { ...(profile.shippingAddress ?? emptyAddress()), country: e.target.value } })} />
              </div>
            </div>
          </div>
        )}

        {showBilling && (
          <div className="opt-subcard">
            <strong style={{ fontSize: 13 }}>Billing Address (isolated)</strong>
            <div className="opt-grid-2" style={{ marginTop: 10 }}>
              <div className="opt-field">
                <label>Billing Name</label>
                <input className="ff-input" value={profile.billingAddress?.fullName ?? ''} onChange={(e) => setProfile({ ...profile, billingAddress: { ...(profile.billingAddress ?? emptyAddress()), fullName: e.target.value } })} />
              </div>
              <div className="opt-field">
                <label>Street Address</label>
                <input className="ff-input" value={profile.billingAddress?.line1 ?? ''} onChange={(e) => setProfile({ ...profile, billingAddress: { ...(profile.billingAddress ?? emptyAddress()), line1: e.target.value } })} />
              </div>
              <div className="opt-field">
                <label>City</label>
                <input className="ff-input" value={profile.billingAddress?.city ?? ''} onChange={(e) => setProfile({ ...profile, billingAddress: { ...(profile.billingAddress ?? emptyAddress()), city: e.target.value } })} />
              </div>
              <div className="opt-field">
                <label>Postal Code</label>
                <input className="ff-input" value={profile.billingAddress?.postalCode ?? ''} onChange={(e) => setProfile({ ...profile, billingAddress: { ...(profile.billingAddress ?? emptyAddress()), postalCode: e.target.value } })} />
              </div>
              <div className="opt-field">
                <label>Country</label>
                <input className="ff-input" value={profile.billingAddress?.country ?? ''} onChange={(e) => setProfile({ ...profile, billingAddress: { ...(profile.billingAddress ?? emptyAddress()), country: e.target.value } })} />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Professional Links & Summary */}
      <div className="opt-card">
        <h3>Professional Links & Skills</h3>
        <p className="opt-card-desc">LinkedIn, GitHub, portfolio, and personal website are kept strictly distinct.</p>
        <div className="opt-grid-2">
          <div className="opt-field">
            <label htmlFor="pr-title">Current Job Title</label>
            <input id="pr-title" className="ff-input" value={profile.professional.currentTitle} onChange={(e) => setProfile({ ...profile, professional: { ...profile.professional, currentTitle: e.target.value } })} />
          </div>
          <div className="opt-field">
            <label htmlFor="pr-comp">Current Company</label>
            <input id="pr-comp" className="ff-input" value={profile.professional.currentCompany} onChange={(e) => setProfile({ ...profile, professional: { ...profile.professional, currentCompany: e.target.value } })} />
          </div>
          <div className="opt-field">
            <label htmlFor="pr-li">LinkedIn URL</label>
            <input id="pr-li" type="url" className="ff-input" placeholder="https://linkedin.com/in/..." value={profile.professional.linkedinUrl} onChange={(e) => setProfile({ ...profile, professional: { ...profile.professional, linkedinUrl: e.target.value } })} />
          </div>
          <div className="opt-field">
            <label htmlFor="pr-gh">GitHub URL</label>
            <input id="pr-gh" type="url" className="ff-input" placeholder="https://github.com/..." value={profile.professional.githubUrl} onChange={(e) => setProfile({ ...profile, professional: { ...profile.professional, githubUrl: e.target.value } })} />
          </div>
          <div className="opt-field">
            <label htmlFor="pr-port">Portfolio URL</label>
            <input id="pr-port" type="url" className="ff-input" placeholder="https://..." value={profile.professional.portfolioUrl} onChange={(e) => setProfile({ ...profile, professional: { ...profile.professional, portfolioUrl: e.target.value } })} />
          </div>
          <div className="opt-field">
            <label htmlFor="pr-web">Personal Website</label>
            <input id="pr-web" type="url" className="ff-input" placeholder="https://..." value={profile.professional.personalWebsite} onChange={(e) => setProfile({ ...profile, professional: { ...profile.professional, personalWebsite: e.target.value } })} />
          </div>
          <div className="opt-field">
            <label htmlFor="pr-tw">Twitter / X URL</label>
            <input id="pr-tw" type="url" className="ff-input" value={profile.professional.twitterUrl} onChange={(e) => setProfile({ ...profile, professional: { ...profile.professional, twitterUrl: e.target.value } })} />
          </div>
          <div className="opt-field">
            <label htmlFor="pr-other">Other URL</label>
            <input id="pr-other" type="url" className="ff-input" value={profile.professional.otherUrl} onChange={(e) => setProfile({ ...profile, professional: { ...profile.professional, otherUrl: e.target.value } })} />
          </div>
          <div className="opt-field">
            <label htmlFor="pr-skills">Skills (comma-separated)</label>
            <input id="pr-skills" className="ff-input" value={skillsText} onChange={(e) => setSkillsText(e.target.value)} />
          </div>
          <div className="opt-field">
            <label htmlFor="pr-langs">Languages (comma-separated)</label>
            <input id="pr-langs" className="ff-input" value={langsText} onChange={(e) => setLangsText(e.target.value)} />
          </div>
        </div>
        <div className="opt-field" style={{ marginTop: 12 }}>
          <label htmlFor="pr-summary">Short Professional Summary</label>
          <textarea id="pr-summary" className="ff-textarea" value={profile.professional.summary} onChange={(e) => setProfile({ ...profile, professional: { ...profile.professional, summary: e.target.value } })} />
        </div>
      </div>

      {/* Repeatable Employment */}
      <div className="opt-card">
        <div className="opt-subcard-head" style={{ marginBottom: 4 }}>
          <div>
            <h3>Employment History ({profile.employment.length})</h3>
            <p className="opt-card-desc" style={{ marginBottom: 0 }}>
              Each employer stays paired with its own title and dates. Dates accept <code>YYYY</code>, <code>YYYY-MM</code>, or <code>YYYY-MM-DD</code>.
            </p>
          </div>
          <button className="ff-btn ff-btn-sm" type="button" onClick={addEmployment} data-testid="btn-add-employment">
            <Plus size={13} /> Add job
          </button>
        </div>

        {profile.employment.map((emp, idx) => (
          <div key={emp.id} className="opt-subcard">
            <div className="opt-subcard-head">
              <strong style={{ fontSize: 13 }}>Role #{idx + 1} {emp.employer ? `— ${emp.employer}` : ''}</strong>
              <button
                className="ff-btn ff-btn-ghost ff-btn-sm"
                type="button"
                onClick={() => setProfile((p) => ({ ...p, employment: p.employment.filter((x) => x.id !== emp.id) }))}
                aria-label={`Remove role ${idx + 1}`}
              >
                <Trash2 size={13} /> Remove
              </button>
            </div>
            <div className="opt-grid-2">
              <div className="opt-field">
                <label>Employer / Company</label>
                <input className="ff-input" value={emp.employer} onChange={(e) => updateEmployment(emp.id, { employer: e.target.value })} />
              </div>
              <div className="opt-field">
                <label>Job Title</label>
                <input className="ff-input" value={emp.title} onChange={(e) => updateEmployment(emp.id, { title: e.target.value })} />
              </div>
              <div className="opt-field">
                <label>Start Date (YYYY / YYYY-MM / YYYY-MM-DD)</label>
                <input
                  className="ff-input"
                  placeholder="2023-04"
                  defaultValue={formatDateInput(emp.startDate)}
                  onBlur={(e) => updateEmployment(emp.id, { startDate: parsePartialDateInput(e.target.value) ?? undefined })}
                />
              </div>
              <div className="opt-field">
                <label>End Date</label>
                <input
                  className="ff-input"
                  placeholder={emp.isCurrent ? 'Current role' : '2025-11'}
                  disabled={emp.isCurrent}
                  defaultValue={formatDateInput(emp.endDate)}
                  onBlur={(e) => updateEmployment(emp.id, { endDate: parsePartialDateInput(e.target.value) ?? undefined })}
                />
              </div>
              <div className="opt-field">
                <label>Location</label>
                <input className="ff-input" value={emp.location} onChange={(e) => updateEmployment(emp.id, { location: e.target.value })} />
              </div>
              <div className="opt-field" style={{ justifyContent: 'center' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', marginTop: 18 }}>
                  <input type="checkbox" checked={emp.isCurrent} onChange={(e) => updateEmployment(emp.id, { isCurrent: e.target.checked })} />
                  I currently work here
                </label>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Repeatable Education */}
      <div className="opt-card">
        <div className="opt-subcard-head" style={{ marginBottom: 4 }}>
          <div>
            <h3>Education ({profile.education.length})</h3>
            <p className="opt-card-desc" style={{ marginBottom: 0 }}>Keep degrees and dates separated cleanly per institution.</p>
          </div>
          <button className="ff-btn ff-btn-sm" type="button" onClick={addEducation} data-testid="btn-add-education">
            <Plus size={13} /> Add education
          </button>
        </div>

        {profile.education.map((edu, idx) => (
          <div key={edu.id} className="opt-subcard">
            <div className="opt-subcard-head">
              <strong style={{ fontSize: 13 }}>Education #{idx + 1} {edu.school ? `— ${edu.school}` : ''}</strong>
              <button
                className="ff-btn ff-btn-ghost ff-btn-sm"
                type="button"
                onClick={() => setProfile((p) => ({ ...p, education: p.education.filter((x) => x.id !== edu.id) }))}
                aria-label={`Remove education ${idx + 1}`}
              >
                <Trash2 size={13} /> Remove
              </button>
            </div>
            <div className="opt-grid-2">
              <div className="opt-field">
                <label>School / University</label>
                <input className="ff-input" value={edu.school} onChange={(e) => updateEducation(edu.id, { school: e.target.value })} />
              </div>
              <div className="opt-field">
                <label>Degree</label>
                <input className="ff-input" value={edu.degree} onChange={(e) => updateEducation(edu.id, { degree: e.target.value })} />
              </div>
              <div className="opt-field">
                <label>Field of Study</label>
                <input className="ff-input" value={edu.fieldOfStudy} onChange={(e) => updateEducation(edu.id, { fieldOfStudy: e.target.value })} />
              </div>
              <div className="opt-field">
                <label>GPA / Grade</label>
                <input className="ff-input" value={edu.gpa} onChange={(e) => updateEducation(edu.id, { gpa: e.target.value })} />
              </div>
              <div className="opt-field">
                <label>Start Date</label>
                <input
                  className="ff-input"
                  placeholder="2018"
                  defaultValue={formatDateInput(edu.startDate)}
                  onBlur={(e) => updateEducation(edu.id, { startDate: parsePartialDateInput(e.target.value) ?? undefined })}
                />
              </div>
              <div className="opt-field">
                <label>End / Graduation Date</label>
                <input
                  className="ff-input"
                  placeholder="2022"
                  defaultValue={formatDateInput(edu.endDate)}
                  onBlur={(e) => updateEducation(edu.id, { endDate: parsePartialDateInput(e.target.value) ?? undefined })}
                />
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Separate Reference */}
      <div className="opt-card">
        <div className="opt-subcard-head">
          <div>
            <h3>Reference (isolated)</h3>
            <p className="opt-card-desc" style={{ marginBottom: 0 }}>
              Never mixed with your personal name, email, or phone number.
            </p>
          </div>
          <button
            className="ff-btn ff-btn-sm"
            type="button"
            onClick={() => {
              setShowReference(!showReference);
              if (!profile.reference) {
                setProfile({
                  ...profile,
                  reference: { name: '', relationship: '', company: '', title: '', email: '', phone: '' },
                });
              }
            }}
          >
            {showReference ? 'Hide reference' : 'Configure reference'}
          </button>
        </div>

        {showReference && (
          <div className="opt-grid-2">
            <div className="opt-field">
              <label>Reference Name</label>
              <input className="ff-input" value={profile.reference?.name ?? ''} onChange={(e) => setProfile({ ...profile, reference: { ...(profile.reference ?? { name: '', relationship: '', company: '', title: '', email: '', phone: '' }), name: e.target.value } })} />
            </div>
            <div className="opt-field">
              <label>Relationship</label>
              <input className="ff-input" value={profile.reference?.relationship ?? ''} onChange={(e) => setProfile({ ...profile, reference: { ...(profile.reference ?? { name: '', relationship: '', company: '', title: '', email: '', phone: '' }), relationship: e.target.value } })} />
            </div>
            <div className="opt-field">
              <label>Reference Email</label>
              <input type="email" className="ff-input" value={profile.reference?.email ?? ''} onChange={(e) => setProfile({ ...profile, reference: { ...(profile.reference ?? { name: '', relationship: '', company: '', title: '', email: '', phone: '' }), email: e.target.value } })} />
            </div>
            <div className="opt-field">
              <label>Reference Phone</label>
              <input type="tel" className="ff-input" value={profile.reference?.phone ?? ''} onChange={(e) => setProfile({ ...profile, reference: { ...(profile.reference ?? { name: '', relationship: '', company: '', title: '', email: '', phone: '' }), phone: e.target.value } })} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
