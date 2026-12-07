import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { showReadFlowDialog } from "../../../../components/ReadFlowDialog";
import { CONFIRMATION_METHODS, createSchoolAdmin, getAdminUserError } from "../../services/adminUsers";
import { listSchools, type School } from "../../services/schools";
import {
  FULL_NAME_MAX_LENGTH,
  getFullNameValidationError,
  isValidSignupEmail,
  normalizeAuthEmail,
} from "../../utils/authOnboarding";
import "../../../../pages/admin/UserManagementPage.css";
import "./CreateSchoolAdminPage.css";

type FieldErrors = Partial<Record<"email" | "firstName" | "lastName" | "schoolId" | "reference" | "confirmationMethod" | "authorizingPosition" | "note", string>>;

const SCHOOL_ACCOUNTS_PATH = "/system-admin/users?section=school";
const INVITATION_SENT_TITLE = "Invitation sent";
const INVITATION_SENT_MESSAGE = "The authorization was recorded and the invitation has been sent. The account will receive School Admin access only after the invitee accepts the invitation.";
const AUTHORIZING_POSITIONS = ["School Principal", "Assistant Principal", "School Head", "School Director", "Schools Division Superintendent"];
const OTHER_POSITION = "other";
const POSITION_MAX_LENGTH = 100;
const NOTE_MAX_LENGTH = 500;

// M1 F8 (System Admin only). The System Admin records the authorization decision and sends an invitation. The
// account gets NO School Admin access until the invitee accepts (enforced on the server and in the database).
// The server re-checks the role; no password and no role is chosen here.
export default function CreateSchoolAdminPage() {
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [reference, setReference] = useState("");
  const [confirmationMethod, setConfirmationMethod] = useState("");
  const [authorizingPosition, setAuthorizingPosition] = useState("");
  const [otherPosition, setOtherPosition] = useState("");
  const [note, setNote] = useState("");
  // F9: the one school this School Admin will manage (active schools only; re-checked on the server).
  const [schoolId, setSchoolId] = useState("");
  const [schools, setSchools] = useState<School[]>([]);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  // Set from the first submit until the success modal closes: blocks a second send even within the same tick.
  const busy = useRef(false);
  const firstNameInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    listSchools()
      .then((rows) => { if (active) setSchools(rows.filter((school) => school.status === "active")); })
      .catch((loadError) => { if (active) setError(getAdminUserError(loadError)); });
    return () => { active = false; };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || busy.current) return;
    const givenName = firstName.trim();
    const familyName = lastName.trim();
    const fullName = `${givenName} ${familyName}`.replace(/\s+/g, " ");
    const ref = reference.trim();
    const position = authorizingPosition === OTHER_POSITION ? otherPosition.trim() : authorizingPosition;
    let positionError;
    if (authorizingPosition === OTHER_POSITION) {
      if (position.length < 2 || position.length > POSITION_MAX_LENGTH) {
        positionError = `Enter the position (2 to ${POSITION_MAX_LENGTH} characters).`;
      }
    } else if (!AUTHORIZING_POSITIONS.includes(position)) {
      positionError = "Choose the position of the person who authorized the request.";
    }
    const nextErrors: FieldErrors = {
      email: isValidSignupEmail(email) ? undefined : "Enter a valid email address.",
      firstName: givenName ? undefined : "Enter the first name.",
      lastName: familyName ? undefined : "Enter the last name.",
      schoolId: schools.some((school) => school.id === schoolId) ? undefined : "Choose the school this School Admin will manage.",
      reference: ref.length >= 5 && ref.length <= 300 ? undefined : "Enter the authorization reference (5 to 300 characters).",
      confirmationMethod: confirmationMethod ? undefined : "Choose how you confirmed the request.",
      authorizingPosition: positionError,
      note: note.length <= NOTE_MAX_LENGTH ? undefined : `The note can be at most ${NOTE_MAX_LENGTH} characters.`,
    };
    if (givenName && familyName && getFullNameValidationError(fullName)) {
      nextErrors.lastName = fullName.length > FULL_NAME_MAX_LENGTH
        ? `First and last names together must be ${FULL_NAME_MAX_LENGTH} characters or fewer, including the space between them.`
        : "Enter the School Admin's name.";
    }
    setErrors(nextErrors);
    setError("");
    if (Object.values(nextErrors).some(Boolean)) return;

    busy.current = true;
    setSubmitting(true);
    let sent = false;
    try {
      await createSchoolAdmin({
        email: normalizeAuthEmail(email),
        fullName,
        schoolId,
        authorization: { reference: ref, confirmationMethod, authorizingPosition: position, note: note.trim() || undefined },
      });
      sent = true;
      setEmail(""); setFirstName(""); setLastName(""); setSchoolId(""); setReference(""); setConfirmationMethod(""); setAuthorizingPosition(""); setOtherPosition(""); setNote("");
    } catch (createError) {
      setError(getAdminUserError(createError));
    } finally {
      setSubmitting(false);
    }
    if (!sent) { busy.current = false; return; }
    // Centered modal (shared native <dialog>: focus moves in, the page behind is inert, Escape = Close).
    let viewAccounts = false;
    try {
      viewAccounts = await showReadFlowDialog(INVITATION_SENT_MESSAGE, "confirmation",
        { title: INVITATION_SENT_TITLE, confirm: "View School Accounts", cancel: "Close" });
    } finally {
      busy.current = false;
    }
    if (viewAccounts) navigate(SCHOOL_ACCOUNTS_PATH);
    else firstNameInput.current?.focus(); // Close or Escape: ready for the next invitation.
  }

  const field = (name: keyof FieldErrors) => ({
    "aria-invalid": Boolean(errors[name]),
    "aria-describedby": errors[name] ? `schoolAdmin-${name}-error` : undefined,
    disabled: submitting,
  });
  const fieldError = (name: keyof FieldErrors) => errors[name] && <small id={`schoolAdmin-${name}-error`} role="alert">{errors[name]}</small>;

  return (
    <section className="admin-users-page create-school-admin-page">
      <Link to={SCHOOL_ACCOUNTS_PATH}>Back to School Accounts</Link>
      <header className="admin-users-header">
        <div>
          <h1>Create School Admin</h1>
          <p>
            The new School Admin will receive an email to set up their account. Access will be granted only after the
            invitation is accepted.
          </p>
        </div>
      </header>

      {error && <p className="admin-users-message admin-users-message--error" role="alert">{error}</p>}

      <form className="create-school-admin-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
        <fieldset>
          <legend>Invitee</legend>
          <div className="create-school-admin-name-fields">
            <label>
              <span>First Name</span>
              <input ref={firstNameInput} name="firstName" type="text" autoComplete="given-name" required
                maxLength={FULL_NAME_MAX_LENGTH} value={firstName} onChange={(event) => setFirstName(event.target.value)} {...field("firstName")} />
              {fieldError("firstName")}
            </label>
            <label>
              <span>Last Name</span>
              <input name="lastName" type="text" autoComplete="family-name" required
                maxLength={FULL_NAME_MAX_LENGTH} value={lastName} onChange={(event) => setLastName(event.target.value)} {...field("lastName")} />
              {fieldError("lastName")}
            </label>
          </div>
          <label>
            <span>Email address</span>
            <input type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} {...field("email")} />
            {fieldError("email")}
          </label>
          <label>
            <span>School</span>
            <select value={schoolId} onChange={(event) => setSchoolId(event.target.value)} {...field("schoolId")}>
              <option value="">Choose a school</option>
              {schools.map((school) => <option key={school.id} value={school.id}>{school.name} ({school.code})</option>)}
            </select>
            {fieldError("schoolId")}
          </label>
        </fieldset>

        <section className="create-school-admin-capabilities" aria-labelledby="school-admin-capabilities-title">
          <h2 id="school-admin-capabilities-title">School Admin capabilities</h2>
          <p className="create-school-admin-hint">After accepting the invitation, the School Admin can do the following for their assigned school.</p>
          <ul>
            <li>Invite teachers, review teacher registrations, and manage teacher and student account status.</li>
            <li>Manage learning rooms, reading materials, and reading modules.</li>
            <li>Manage assessment packages and assignments, and review student diagnostic and reading results.</li>
            <li>View school analytics, student performance, and reports.</li>
          </ul>
        </section>

        <fieldset>
          <legend>Authorization record</legend>
          <p className="create-school-admin-hint">
            Record the basis for approving this School Admin invitation. This is an internal record of the System Admin’s
            decision. The invitee will receive School Admin access only after accepting the invitation.
          </p>
          <label>
            <span>Position of the person who authorized the request</span>
            <select value={authorizingPosition} onChange={(event) => {
              setAuthorizingPosition(event.target.value);
              setErrors((current) => ({ ...current, authorizingPosition: undefined }));
            }} {...(authorizingPosition === OTHER_POSITION ? { disabled: submitting } : field("authorizingPosition"))}>
              <option value="">Choose a position</option>
              {AUTHORIZING_POSITIONS.map((position) => <option key={position} value={position}>{position}</option>)}
              <option value={OTHER_POSITION}>Other</option>
            </select>
            {authorizingPosition !== OTHER_POSITION && fieldError("authorizingPosition")}
          </label>
          {authorizingPosition === OTHER_POSITION && (
            <label>
              <span>Specify the position</span>
              <input type="text" autoComplete="off" maxLength={POSITION_MAX_LENGTH} value={otherPosition}
                onChange={(event) => setOtherPosition(event.target.value)} {...field("authorizingPosition")} />
              {fieldError("authorizingPosition")}
            </label>
          )}
          <label>
            <span>How you confirmed the request</span>
            <select value={confirmationMethod} onChange={(event) => setConfirmationMethod(event.target.value)} {...field("confirmationMethod")}>
              <option value="">Choose a method</option>
              {CONFIRMATION_METHODS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            {fieldError("confirmationMethod")}
          </label>
          <label>
            <span>Authorization reference</span>
            <input type="text" autoComplete="off" maxLength={300} placeholder="For example: request letter dated 18 Nov 2026" value={reference}
              onChange={(event) => setReference(event.target.value)} {...field("reference")} />
            {fieldError("reference")}
          </label>
          <label>
            <span id="schoolAdmin-note-label">Note (optional)</span>
            <textarea maxLength={NOTE_MAX_LENGTH} rows={3} value={note} onChange={(event) => setNote(event.target.value)} {...field("note")}
              aria-labelledby="schoolAdmin-note-label" aria-describedby={errors.note ? "schoolAdmin-note-count schoolAdmin-note-error" : "schoolAdmin-note-count"} />
            <span id="schoolAdmin-note-count" className="create-school-admin-hint">{note.length} / {NOTE_MAX_LENGTH} characters</span>
            {fieldError("note")}
          </label>
        </fieldset>

        <button type="submit" disabled={submitting}>
          {submitting ? "Sending invitation…" : "Record authorization and send invitation"}
        </button>
      </form>
    </section>
  );
}
