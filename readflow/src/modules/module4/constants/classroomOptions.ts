/** Labels are shared by Teacher and School Admin classroom forms. */
export const CLASSROOM_OPTIONS = {
  roomNames: ["Room 101", "Room 102", "Room 103", "Room 104", "Room 105"],
  gradeLevels: ["Grade 1", "Grade 2", "Grade 3", "Grade 4", "Grade 5", "Grade 6"],
  subjects: [{ value: "en", label: "English" }, { value: "fil", label: "Filipino" }],
  sections: ["Section A", "Section B", "Section C", "Section D", "Section E"],
} as const;

/** Existing sections may be retained; new selections must use the standard list. */
export function isValidClassroomSection(value: string, existing?: string | null): boolean {
  return CLASSROOM_OPTIONS.sections.some(section => section === value)
    || (existing !== undefined && value === (existing ?? ""));
}

/** Retain an existing name on edit; new names must use the standard list. */
export function isValidClassroomRoomName(value: string, existing?: string | null): boolean {
  return Boolean(value.trim()) && (CLASSROOM_OPTIONS.roomNames.some(name => name === value)
    || (existing != null && value === existing));
}
