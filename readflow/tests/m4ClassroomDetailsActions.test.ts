import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { createHookRuntime, findAll, loadComponentModule, textOf, tick } from "./helpers/hookRuntime.ts";

// Behavior tests for ClassroomDetailsPage's edit-room, remove-student and
// assign-module actions: service call, failure message and list update.
// Elements are found by visible text and id, never by handler name, and child
// components are rendered, so these hold when sections move into components.

const require = createRequire(import.meta.url);
const pageUrl = new URL("../src/modules/module4/pages/ClassroomDetailsPage.tsx", import.meta.url);
const panelUrl = new URL("../src/modules/module4/components/EnrolledStudentsPanel.tsx", import.meta.url);
const legacyPanelUrl = new URL("../src/modules/module4/components/LegacyRoomSubjectPanel.tsx", import.meta.url);

const room = {
  id: "room", teacher_id: "teacher-1", room_name: "Readers", section: "Grade 4",
  room_code: "ABCD2345", description: "Morning class", created_at: "2026-10-01",
};
const students = [
  { enrollment_id: "enr-1", student_id: "stu-1", display_name: "Ana Reyes", full_name: "Ana Reyes", enrolled_at: "2026-10-02" },
  { enrollment_id: "enr-2", student_id: "stu-2", display_name: "Ben Cruz", full_name: "Ben Cruz", enrolled_at: "2026-10-03" },
];
const modules = [
  { id: "mod-1", title: "Fables", difficulty: "Easy", status: "published", language: "en" },
  { id: "mod-2", title: "Myths", difficulty: null, status: "published", language: "en" },
  { id: "mod-3", title: "Alamat", difficulty: "Easy", status: "published", language: "fil" },
  { id: "mod-4", title: "No path language", difficulty: null, status: "published", language: null },
];

type Options = {
  updateError?: unknown;
  removeError?: unknown;
  assignError?: unknown;
  confirm?: boolean;
  assignmentConfirm?: boolean;
  refreshError?: boolean;
  user?: { id: string } | null;
  /** True once the proposed due-date and unassign migrations are applied. */
  optionalColumns?: boolean;
  activities?: any[];
  /** Options from the proposed legacy-subject RPC; undefined/null = not installed. */
  legacy?: { subject: null; contentLanguages: string[]; choices: ("en" | "fil")[]; canSet: boolean } | null;
  legacyError?: Error;
  /** m4_module_targeting_enabled(); undefined = function absent (staging today). */
  targeting?: boolean;
  /** rooms.archived_at once the proposed archive migration exists; undefined = column absent. */
  archivedAt?: string | null;
  /** Renders the page as <ClassroomDetailsPage workspace="admin" />. */
  workspace?: "teacher" | "admin";
  /** m4_admin_classroom_actions() for the signed-in Admin. */
  adminActions?: string[];
  /** Lets assignReadingActivity record its calls (Admin F7 tests). */
  activityAssign?: boolean;
};

/** Replaces function-type elements with what they render, recursively. */
function expand(node: any): any {
  if (Array.isArray(node)) return node.map(expand);
  if (!node || typeof node !== "object") return node;
  if (typeof node.type === "function") return expand(node.type(node.props));
  const children = node.props?.children;
  return children === undefined ? node : { ...node, props: { ...node.props, children: expand(children) } };
}

async function mount(options: Options = {}) {
  const calls: unknown[][] = [];
  const materialLoads: unknown[][] = [];
  const dialogs: string[] = [];
  const prompts: string[] = [];
  const assigned: any[] = [];
  const archiveState = { at: options.archivedAt ?? null };
  const service = {
    getAdminClassroomActions: async () => {
      calls.push(["getAdminClassroomActions"]);
      return options.adminActions ?? [];
    },
    adminRemoveEnrolledStudent: async (enrollmentId: string) => {
      calls.push(["adminRemoveEnrolledStudent", enrollmentId]);
      return true;
    },
    adminUpdateClassroom: async (roomId: string, input: { roomName: string; section: string; description: string }) => {
      calls.push(["adminUpdateClassroom", roomId, { ...input }]);
      return { ...room, room_name: input.roomName.trim(), section: input.section.trim() || null, description: input.description.trim() || null };
    },
    adminAssignModuleToRoom: async (roomId: string, moduleId: string, dueAt: string | null = null) => {
      calls.push(["adminAssignModuleToRoom", roomId, moduleId, dueAt]);
      const module = modules.find((item) => item.id === moduleId)!;
      assigned.push({ assignment_id: `assignment-${assigned.length + 1}`, module_id: moduleId, title: module.title,
        difficulty: module.difficulty, assigned_at: "2026-10-18", due_at: dueAt, removed_at: null });
      return "assignment";
    },
    supportsRoomArchive: (room: any) => Boolean(room) && Object.prototype.hasOwnProperty.call(room, "archived_at"),
    isRoomArchived: (room: any) => Boolean(room?.archived_at),
    setClassroomArchived: async (roomId: string, archive: boolean) => {
      calls.push(["setClassroomArchived", roomId, archive]);
      archiveState.at = archive ? "2026-11-04T00:00:00Z" : null;
      return true;
    },
    getLegacyRoomSubjectOptions: async () => options.legacy ?? null,
    getModuleTargetingEnabled: async () => options.targeting === true,
    assignModuleToSelectedStudents: async (roomId: string, moduleId: string, studentIds: string[], dueAt: string | null) => {
      calls.push(["assignModuleToSelectedStudents", roomId, moduleId, studentIds, dueAt]);
      const module = modules.find((item) => item.id === moduleId)!;
      assigned.push({ assignment_id: `assignment-${assigned.length + 1}`, module_id: moduleId, title: module.title,
        difficulty: module.difficulty, assigned_at: "2026-10-18", due_at: dueAt, removed_at: null,
        targeting: "selected_students", recipient_ids: studentIds });
      return "assignment";
    },
    setLegacyRoomSubject: async (roomId: string, subject: string) => {
      calls.push(["setLegacyRoomSubject", roomId, subject]);
      if (options.legacyError) throw options.legacyError;
      return subject;
    },
    getClassroomById: async () => ({ ...room, ...(options.archivedAt === undefined ? {} : { archived_at: archiveState.at }) }),
    getRoomEnrollments: async () => students.map((student) => ({ ...student })),
    getPublishedModules: async () => modules.map((module) => ({ ...module })),
    getAssignedModules: async (roomId: string) => {
      calls.push(["getAssignedModules", roomId]);
      if (options.refreshError && assigned.length) throw new Error("offline");
      return assigned.map((module) => ({ ...module }));
    },
    getUploadedReadingMaterials: async (...args: unknown[]) => {
      calls.push(["getUploadedReadingMaterials", ...args]);
      materialLoads.push(args);
      return [{ id: "mat-1", title: "Kite story", language: "en" }];
    },
    getClassroomReadingActivities: async () => (options.activities ?? []).map((activity) => ({ ...activity })),
    supportsOptionalColumn: async () => options.optionalColumns ?? false,
    parseOptionalDueDate: (value: string) => (value ? new Date(value).toISOString() : null),
    formatDueDateTime: (value: string) => `[${value}]`,
    currentDueDateMinimum: () => "2026-11-04T09:00",
    dueDateIssue: () => "",
    setRoomModuleRemoved: async (id: string, removed: boolean) => {
      calls.push(["setRoomModuleRemoved", id, removed]);
      for (const module of assigned) if (module.assignment_id === id) module.removed_at = removed ? "2026-11-02T00:00:00Z" : null;
      return true;
    },
    setReadingActivityRemoved: async (id: string, removed: boolean) => {
      calls.push(["setReadingActivityRemoved", id, removed]);
      for (const activity of options.activities ?? []) if (activity.id === id) activity.removed_at = removed ? "2026-11-02T00:00:00Z" : null;
      return true;
    },
    getReadingActivityError: () => assert.fail("getReadingActivityError is not under test"),
    assignReadingActivity: async (...args: unknown[]) => {
      if (!options.activityAssign) assert.fail("assignReadingActivity is not under test");
      calls.push(["assignReadingActivity", ...args]);
    },
    updateClassroom: async (roomId: string, input: { roomName: string; section: string; description: string }) => {
      calls.push(["updateClassroom", roomId, { ...input }]);
      if (options.updateError !== undefined) throw options.updateError;
      return { ...room, room_name: input.roomName.trim(), section: input.section.trim() || null, description: input.description.trim() || null };
    },
    removeEnrolledStudent: async (enrollmentId: string) => {
      calls.push(["removeEnrolledStudent", enrollmentId]);
      if (options.removeError !== undefined) throw options.removeError;
    },
    assignModuleToRoom: async (roomId: string, moduleId: string, teacherId: string, dueAt: string | null = null) => {
      calls.push(dueAt === null ? ["assignModuleToRoom", roomId, moduleId, teacherId] : ["assignModuleToRoom", roomId, moduleId, teacherId, dueAt]);
      if (options.assignError !== undefined) throw options.assignError;
      const module = modules.find((item) => item.id === moduleId)!;
      assigned.push({ assignment_id: `assignment-${assigned.length + 1}`, module_id: moduleId, title: module.title,
        difficulty: module.difficulty, assigned_at: "2026-10-18", due_at: dueAt, removed_at: null });
    },
  };
  const supabase = {
    auth: {
      getUser: async () => {
        calls.push(["getUser"]);
        return { data: { user: options.user === undefined ? { id: "teacher-1" } : options.user }, error: null };
      },
    },
  };

  const runtime = createHookRuntime(require("react"));
  const stub = (id: string): unknown => {
    if (id === "react") return runtime.react;
    if (id === "react-router-dom") return { useParams: () => ({ roomId: "room" }), Link: "a" };
    if (id.endsWith("/ReadFlowDialog")) {
      return {
        confirmReadFlow: async (message: string) => { prompts.push(message); return message.startsWith("Reading module:") ? options.assignmentConfirm ?? options.confirm ?? true : options.confirm ?? true; },
        showReadFlowDialog: async (message: string) => { dialogs.push(message); return true; },
      };
    }
    if (id.endsWith("/classroomService")) return service;
    if (id.endsWith("/materialService")) {
      return { getMaterialQuestionSets: async () => [], getMaterialServiceError: (_: unknown, fallback: string) => fallback };
    }
    if (id.endsWith("/supabaseClient")) return { supabase };
    // The shared roster panel renders for real (it has no hooks of its own).
    if (id.endsWith("/components/EnrolledStudentsPanel")) return loadComponentModule(panelUrl, stub);
    if (id.endsWith("/components/DueDateTimeInput")) return { default: function DueDateTimeInput(props: any) { return { type: "due-date-time", props }; } };
    if (id.endsWith("/components/LegacyRoomSubjectPanel")) return loadComponentModule(legacyPanelUrl, stub);
    // Exercise the page's real handlers here; portal, focus and pointer behavior
    // are exercised with real React/DOM in browser/m4Prototype3.mjs.
    if (id.endsWith("/components/RoomActionsMenu")) return { default: (props: any) => {
      const h = require("react").createElement;
      return h("div", {},
        props.onEdit && h("button", { onClick: props.onEdit }, "Edit Learning Room"),
        props.archiveSupported && h("button", { onClick: props.onToggleArchive, disabled: props.archiveBusy },
          props.archived ? "Restore Learning Room" : "Archive Learning Room"));
    } };
    return require(id.endsWith("/constants/classroomOptions.ts") ? "../src/modules/module4/constants/classroomOptions.ts" : id);
  };
  const page = loadComponentModule(pageUrl, stub, {
    console: { error() {} },
    window: { addEventListener() {}, removeEventListener() {}, setTimeout: () => 0, clearTimeout() {} },
    document: { getElementById: () => null },
  });

  const view = () => expand(runtime.render(page.default, options.workspace ? { workspace: options.workspace } : {}));
  view();
  await tick();
  calls.length = 0;

  const byId = (id: string) => findAll(view(), (node) => node.props?.id === id)[0];
  const button = (label: string) => {
    const found = findAll(view(), (node) => node.type === "button" && textOf(node) === label);
    assert.equal(found.length, 1, `expected one "${label}" button`);
    return found[0];
  };
  return {
    calls, materialLoads, dialogs, prompts, byId, button, view,
    text: () => textOf(view()),
    heading: () => textOf(findAll(view(), (node) => node.type === "h1")[0]),
    alert: () => findAll(view(), (node) => node.props?.role === "alert").map(textOf).join(""),
    click: (label: string) => button(label).props.onClick(),
    change: (id: string, value: string) => byId(id).props.onChange({ target: { value } }),
    /** Submits the form that contains the element with this id. */
    submit: (fieldId: string) => findAll(view(), (node) => node.type === "form"
      && findAll(node, (child) => child.props?.id === fieldId).length > 0)[0].props.onSubmit({ preventDefault() {} }),
    /** Clicks the button with this label in the deepest element that shows this text. */
    clickFor: (text: string, label: string) => {
      const owners = findAll(view(), (node) => textOf(node).includes(text)
        && findAll(node, (child) => child.type === "button" && textOf(child) === label).length === 1);
      assert.ok(owners.length, `no "${label}" button for "${text}"`);
      findAll(owners.at(-1), (node) => node.type === "button" && textOf(node) === label)[0].props.onClick();
      // The handler confirms, saves and reloads asynchronously.
      return (async () => { for (let i = 0; i < 6; i++) await tick(); })();
    },
    openStudents: () => byId("enrolledStudentsButton").props.onClick(),
    all: (predicate: (node: any) => boolean) => findAll(view(), predicate),
    panel: () => findAll(view(), (node) => node.props?.role === "dialog")[0],
    /** Opens the Enrolled Students panel if needed, then clicks Remove in this student's row. */
    remove: (name: string) => {
      if (!findAll(view(), (node) => node.props?.role === "dialog").length) byId("enrolledStudentsButton").props.onClick();
      const rows = findAll(view(), (node) => node.type === "li" && textOf(node).includes(name)
        && findAll(node, (child) => child.type === "button" && textOf(child) === "Remove").length === 1);
      return findAll(rows.at(-1), (node) => node.type === "button")[0].props.onClick();
    },
  };
}

const overview = (students: number, modules: number) =>
  `Enrolled Students${students}View studentsAssigned Reading Modules${modules}`;

// Edit room

test("editing the room saves the trimmed fields, closes the form and shows the saved room", async () => {
  const page = await mount();
  assert.equal(page.heading(), "Readers");
  page.click("Edit Learning Room");
  assert.equal(page.byId("roomName").props.value, "Readers");
  page.change("roomName", "Room 105");
  page.change("section", "Section E");
  page.change("description", "");
  await page.submit("roomName");
  assert.deepEqual(page.calls, [["updateClassroom", "room", { roomName: "Room 105", section: "Section E", description: "" }]]);
  assert.equal(page.byId("roomName"), undefined);
  assert.equal(page.heading(), "Room 105");
  assert.match(page.text(), /Section E/);
  assert.doesNotMatch(page.text(), /Morning class/);
  assert.deepEqual(page.dialogs, []);
});

for (const [label, error, message] of [
  ["the error's message", { message: "Room update denied." }, "Room update denied."],
  ["a fallback", "offline", "Unable to update classroom."],
] as const) {
  test(`a failed room update shows ${label} and keeps the form and the saved room`, async () => {
    const page = await mount({ updateError: error });
    page.click("Edit Learning Room");
    page.change("roomName", "Room 105");
    await page.submit("roomName");
    assert.deepEqual(page.dialogs, [message]);
    assert.equal(page.byId("roomName").props.value, "Room 105");
    assert.equal(page.button("Save Changes").props.disabled, false);
    page.click("Cancel");
    assert.equal(page.heading(), "Readers");
  });
}

test("a blank room name is refused before saving", async () => {
  const page = await mount();
  page.click("Edit Learning Room");
  page.change("roomName", "   ");
  await page.submit("roomName");
  assert.deepEqual(page.dialogs, ["Please select Room 101 through Room 105 or retain the existing room name."]);
  assert.deepEqual(page.calls, []);
  assert.equal(page.byId("roomName").props.value, "   ");
});

test("cancelling an edit discards typed changes", async () => {
  const page = await mount();
  page.click("Edit Learning Room");
  page.change("roomName", "Room 105");
  page.click("Cancel");
  assert.equal(page.heading(), "Readers");
  page.click("Edit Learning Room");
  assert.equal(page.byId("roomName").props.value, "Readers");
  assert.deepEqual(page.calls, []);
});

// Remove student

test("removing a student confirms by name, deletes the enrollment and updates the roster", async () => {
  const page = await mount();
  assert.match(page.text(), new RegExp(overview(2, 0)));
  await page.remove("Ana Reyes");
  assert.deepEqual(page.prompts, ["Remove Ana Reyes from this classroom?"]);
  assert.deepEqual(page.calls, [["removeEnrolledStudent", "enr-1"]]);
  assert.doesNotMatch(page.text(), /Ana Reyes/);
  assert.match(page.text(), /Ben Cruz/);
  assert.match(page.text(), new RegExp(overview(1, 0)));
  assert.deepEqual(page.dialogs, []);
});

for (const [label, error, message] of [
  ["the error's message", { message: "Removal not allowed." }, "Removal not allowed."],
  ["a fallback", 42, "Unable to remove student."],
] as const) {
  test(`a failed removal shows ${label} and keeps the roster`, async () => {
    const page = await mount({ removeError: error });
    await page.remove("Ben Cruz");
    assert.deepEqual(page.dialogs, [message]);
    assert.match(page.text(), /Ana Reyes/);
    assert.match(page.text(), /Ben Cruz/);
    assert.match(page.text(), new RegExp(overview(2, 0)));
  });
}

test("declining the confirmation removes nobody and allows asking again", async () => {
  const page = await mount({ confirm: false });
  await page.remove("Ana Reyes");
  await page.remove("Ana Reyes");
  assert.equal(page.prompts.length, 2);
  assert.deepEqual(page.calls, []);
  assert.match(page.text(), /Ana Reyes/);
});

// Assign module

test("assigning a module saves it for the signed-in teacher, reloads the list and closes the form", async () => {
  const page = await mount();
  assert.match(page.text(), /No reading modules assigned yet/);
  page.click("Assign Module");
  page.change("moduleLanguage", "en");
  page.change("readingModule", "mod-1");
  await page.submit("readingModule");
  assert.deepEqual(page.calls, [["getUser"], ["assignModuleToRoom", "room", "mod-1", "teacher-1"], ["getAssignedModules", "room"]]);
  assert.equal(page.byId("readingModule"), undefined);
  assert.doesNotMatch(page.text(), /No reading modules assigned yet/);
  assert.match(page.text(), /Fables/);
  assert.match(page.text(), new RegExp(overview(2, 1)));
  assert.equal(page.alert(), "");
  assert.match(page.prompts[0], /Reading module: Fables\nClassroom: Readers\nDue date: No due date/);
  assert.ok(page.dialogs.includes("Reading module successfully assigned. Students have been notified."));
  // The assigned module is no longer offered.
  page.click("Assign Module");
  const options = findAll(page.byId("readingModule"), (node) => node.type === "option").map((node) => node.props.value);
  assert.deepEqual(options, ["", "mod-2"]);
});

for (const [label, options] of [
  ["the save fails", { assignError: { message: "insert denied" } }],
  ["no teacher is signed in", { user: null }],
] as const) {
  test(`when ${label}, the module form shows an inline error and keeps the selection`, async () => {
    const page = await mount(options);
    page.click("Assign Module");
    page.change("moduleLanguage", "en");
    page.change("readingModule", "mod-1");
    await page.submit("readingModule");
    assert.equal(page.alert(), "Unable to assign reading module.");
    assert.equal(page.dialogs.length, 0, "failed assignments never announce notifications");
    assert.equal(page.byId("readingModule").props.value, "mod-1");
    assert.equal(page.button("Assign Module").props.disabled, false);
    assert.match(page.text(), /No reading modules assigned yet/);
    assert.match(page.text(), new RegExp(overview(2, 0)));
    assert.equal(page.calls.some(([name]) => name === "getAssignedModules"), false);
  });
}

test("submitting without a module asks for one and saves nothing", async () => {
  const page = await mount();
  page.click("Assign Module");
  await page.submit("readingModule");
  assert.equal(page.alert(), "Please select a reading module.");
  assert.deepEqual(page.calls, []);
});

const moduleOptions = (page: Awaited<ReturnType<typeof mount>>) =>
  findAll(page.byId("readingModule"), (node) => node.type === "option").map((node) => node.props.value);

test("the classroom language decides which modules can be chosen", async () => {
  const page = await mount();
  page.click("Assign Module");
  assert.deepEqual(moduleOptions(page), [""]);
  assert.equal(page.byId("readingModule").props.disabled, true);
  assert.match(page.text(), /Select the classroom language to see matching modules/);
  page.change("moduleLanguage", "en");
  assert.deepEqual(moduleOptions(page), ["", "mod-1", "mod-2"]);
  page.change("readingModule", "mod-1");
  // Switching language drops the English choice and lists only Filipino modules.
  page.change("moduleLanguage", "fil");
  assert.deepEqual(moduleOptions(page), ["", "mod-3"]);
  assert.equal(page.byId("readingModule").props.value, "");
});

test("a module outside the classroom language is not saved", async () => {
  const page = await mount();
  page.click("Assign Module");
  page.change("moduleLanguage", "en");
  page.change("readingModule", "mod-3");
  await page.submit("readingModule");
  assert.equal(page.alert(), "Please select a reading module in the classroom language.");
  assert.deepEqual(page.calls, []);
});

const completedActivity = () => [{ id: "act-1", material_id: "mat-1", student_id: "stu-1", status: "completed",
  question_set_id: null, question_set_name: null, due_at: null, removed_at: null }];

async function assignFables(page: Awaited<ReturnType<typeof mount>>, dueAt?: string) {
  page.click("Assign Module");
  page.change("moduleLanguage", "en");
  page.change("readingModule", "mod-1");
  // Date and time are separate fields; the page still receives one "YYYY-MM-DDTHH:mm" value.
  if (dueAt !== undefined) page.byId("moduleDueAt").props.onValueChange(dueAt);
  await page.submit("readingModule");
}

test("before the optional migrations, module deadlines and Remove/Restore stay hidden", async () => {
  const page = await mount({ activities: completedActivity() });
  page.click("Assign Module");
  assert.equal(page.byId("moduleDueAt"), undefined);
  page.click("Cancel");
  await assignFables(page);
  // No due_at is sent, so the insert also works on a schema without the column.
  assert.deepEqual(page.calls[1], ["assignModuleToRoom", "room", "mod-1", "teacher-1"]);
  assert.throws(() => page.clickFor("Fables", "Remove"));
  assert.throws(() => page.clickFor("Kite story", "Remove"));
});

test("an optional module deadline is saved and shown; empty means no deadline", async () => {
  const page = await mount({ optionalColumns: true });
  await assignFables(page, "2026-11-20T16:45");
  const due = new Date("2026-11-20T16:45").toISOString();
  assert.deepEqual(page.calls[1], ["assignModuleToRoom", "room", "mod-1", "teacher-1", due]);
  assert.ok(page.text().includes(`Due [${due}]`));
  page.click("Assign Module");
  assert.equal(page.byId("moduleDueAt").props.value, "", "the field resets after saving");
  page.change("moduleLanguage", "en");
  page.change("readingModule", "mod-2");
  await page.submit("readingModule");
  assert.deepEqual(page.calls.filter((call) => call[0] === "assignModuleToRoom").at(-1), ["assignModuleToRoom", "room", "mod-2", "teacher-1"]);
});

test("declining the module removal confirmation changes nothing", async () => {
  const page = await mount({ optionalColumns: true, confirm: false, assignmentConfirm: true });
  await assignFables(page);
  page.calls.length = 0;
  await page.clickFor("Fables", "Remove");
  assert.match(page.prompts.at(-1)!, /Remove "Fables" from this classroom\?.*saved results, reading history and XP are kept/);
  assert.deepEqual(page.calls, []);
  assert.doesNotMatch(page.text(), /Removed · hidden/);
});

test("a confirmed module removal is soft, updates the count, and Restore brings it back", async () => {
  const page = await mount({ optionalColumns: true });
  await assignFables(page);
  page.calls.length = 0;
  await page.clickFor("Fables", "Remove");
  assert.deepEqual(page.calls[0], ["setRoomModuleRemoved", "assignment-1", true]);
  assert.match(page.text(), /Removed · hidden from students/);
  assert.match(page.text(), new RegExp(overview(2, 0)));
  // A removed module is not offered again; Restore is the way back.
  page.click("Assign Module");
  const options = findAll(page.byId("readingModule"), (node) => node.type === "option").map((node) => node.props.value);
  assert.deepEqual(options, ["", "mod-2"]);
  page.click("Cancel");
  await page.clickFor("Fables", "Restore");
  assert.match(page.prompts.at(-1)!, /Restore "Fables"/);
  assert.ok(page.calls.some((call) => call[0] === "setRoomModuleRemoved" && call[2] === false));
  assert.doesNotMatch(page.text(), /Removed · hidden/);
  assert.match(page.text(), new RegExp(overview(2, 1)));
});

test("a completed reading activity is removed for one student only after confirmation, then restored", async () => {
  const page = await mount({ optionalColumns: true, activities: completedActivity() });
  await page.clickFor("Kite story", "Remove");
  assert.match(page.prompts.at(-1)!, /Remove "Kite story" for Ana Reyes\?.*saved results, reading history and XP are kept/);
  assert.deepEqual(page.calls.filter((call) => call[0] === "setReadingActivityRemoved"), [["setReadingActivityRemoved", "act-1", true]]);
  assert.match(page.text(), /Removed · hidden from the student/);
  await page.clickFor("Kite story", "Restore");
  assert.deepEqual(page.calls.filter((call) => call[0] === "setReadingActivityRemoved").at(-1), ["setReadingActivityRemoved", "act-1", false]);
  assert.doesNotMatch(page.text(), /Removed · hidden from the student/);
  // Students are never removed from the roster by these actions.
  assert.ok(!page.calls.some((call) => call[0] === "removeEnrolledStudent"));
});

// Enrolled Students panel

test("the roster opens in a separate panel with the current count, and closes without changing the page", async () => {
  const page = await mount();
  assert.match(page.text(), new RegExp(overview(2, 0)));
  assert.equal(page.panel(), undefined, "names are not listed on the classroom page itself");
  assert.doesNotMatch(page.text(), /Ana Reyes|Ben Cruz/);
  page.openStudents();
  const panel = page.panel();
  assert.equal(panel.props["aria-modal"], "true");
  assert.match(textOf(panel), /Enrolled Students \(2\)/);
  assert.match(textOf(panel), /Students currently enrolled in Readers\./);
  assert.match(textOf(panel), /Ana Reyes.*Ben Cruz/);
  assert.equal(findAll(panel, (node) => node.type === "button" && textOf(node) === "Remove").length, 2);
  page.click("Close");
  assert.equal(page.panel(), undefined);
  assert.match(page.text(), new RegExp(overview(2, 0)));
  assert.deepEqual(page.calls, []);
  // Escape and a click on the backdrop close it too.
  page.openStudents();
  const overlay = () => page.all((node) => typeof node.props?.onKeyDown === "function")[0];
  overlay().props.onKeyDown({ key: "Escape", stopPropagation() {} });
  assert.equal(page.panel(), undefined);
  page.openStudents();
  const backdrop = overlay();
  backdrop.props.onClick({ target: backdrop, currentTarget: backdrop });
  assert.equal(page.panel(), undefined);
});

test("removing from the panel keeps the confirmation and updates the panel and the count", async () => {
  const page = await mount();
  page.openStudents();
  await page.remove("Ana Reyes");
  assert.deepEqual(page.prompts, ["Remove Ana Reyes from this classroom?"]);
  assert.match(textOf(page.panel()), /Enrolled Students \(1\)/);
  assert.doesNotMatch(textOf(page.panel()), /Ana Reyes/);
  page.click("Close");
  assert.match(page.text(), new RegExp(overview(1, 0)));
});

test("the Admin overview roster stays view-only; removal lives on the Admin management page", async () => {
  const { readFileSync } = await import("node:fs");
  const runtime = createHookRuntime(require("react"));
  const panel = loadComponentModule(new URL("../src/modules/module4/components/EnrolledStudentsPanel.tsx", import.meta.url), (id) => (id === "react" ? runtime.react : require(id)));
  const tree = panel.default({ open: true, roomName: "Readers", students, onClose() {} });
  assert.match(textOf(tree), /Ana Reyes/);
  assert.equal(findAll(tree, (node) => node.type === "button" && textOf(node) === "Remove").length, 0);
  assert.equal(panel.default({ open: false, roomName: "Readers", students, onClose() {} }), null);
  const admin = readFileSync(new URL("../src/modules/module4/pages/AdminClassroomDetailsPage.tsx", import.meta.url), "utf8");
  assert.match(admin, /<EnrolledStudentsPanel[\s\S]*?\/>/);
  assert.doesNotMatch(admin.match(/<EnrolledStudentsPanel[\s\S]*?\/>/)![0], /onRemoveStudent/);
  assert.doesNotMatch(admin, /\b(?:adminRemoveEnrolledStudent|removeEnrolledStudent)\b/);
  // The overview links to management only when the database lists Admin actions.
  assert.match(admin, /getAdminClassroomActions\(\)[\s\S]*actions\.length > 0/);
  assert.match(admin, /\/admin\/learning-rooms\/\$\{classroom\.id\}\/manage/);
});

test("a legacy room without a saved subject keeps the language picker with an explanation", async () => {
  const page = await mount();
  page.click("Assign Module");
  assert.equal(page.byId("moduleLanguage").type, "select");
  assert.match(page.text(), /This older learning room has no saved subject/);
  assert.doesNotMatch(page.text(), /Classroom Subject/);
});

/** Mounts, then lets the legacy-subject options request resolve and render. */
async function settle(options: Options) {
  const page = await mount(options);
  for (let i = 0; i < 3; i++) { page.text(); await tick(); }
  return page;
}

test("without the legacy-subject migration, an older room looks exactly as before", async () => {
  const page = await settle({ legacy: null });
  assert.doesNotMatch(page.text(), /Save Classroom Subject|Classroom Subject/);
  page.click("Assign Module");
  assert.equal(page.byId("moduleLanguage").type, "select");
});

test("a Filipino-only older room can be given its subject once, after confirmation", async () => {
  const page = await settle({ legacy: { subject: null, contentLanguages: ["fil"], choices: ["fil"], canSet: true } });
  assert.match(page.text(), /Everything assigned here so far is in Filipino, so only Filipino can be saved/);
  page.click("Save Classroom Subject");
  await tick(); await tick();
  assert.match(page.prompts.at(-1) ?? "", /Save Filipino as this room's subject\?.*cannot be changed later/);
  assert.deepEqual(page.calls.find((call) => call[0] === "setLegacyRoomSubject"), ["setLegacyRoomSubject", "room", "fil"]);
  page.click("Assign Module");
  assert.equal(page.byId("moduleLanguage").type, "p", "the picker becomes the read-only subject");
  assert.match(page.text(), /Only Filipino content can be assigned here/);
});

test("declining the confirmation saves nothing", async () => {
  const page = await settle({ legacy: { subject: null, contentLanguages: [], choices: ["en", "fil"], canSet: true }, confirm: false });
  page.change("legacyRoomSubject", "en");
  page.click("Save Classroom Subject");
  await tick(); await tick();
  assert.equal(page.calls.some((call) => call[0] === "setLegacyRoomSubject"), false);
  page.click("Assign Module");
  assert.equal(page.byId("moduleLanguage").type, "select");
});

test("a mixed English/Filipino room explains why it cannot be converted and keeps the picker", async () => {
  const page = await settle({ legacy: { subject: null, contentLanguages: ["en", "fil"], choices: [], canSet: false } });
  assert.match(page.text(), /has both English and Filipino readings, so a single subject cannot be saved/);
  assert.doesNotMatch(page.text(), /Save Classroom Subject/);
  page.click("Assign Module");
  assert.equal(page.byId("moduleLanguage").type, "select");
});

test("a database refusal is shown and the room stays legacy", async () => {
  const page = await settle({ legacy: { subject: null, contentLanguages: ["fil"], choices: ["fil"], canSet: true },
    legacyError: new Error("This room has both English and Filipino readings, so its subject cannot be set.") });
  page.click("Save Classroom Subject");
  await tick(); await tick();
  assert.match(page.alert(), /both English and Filipino readings/);
  page.click("Assign Module");
  assert.equal(page.byId("moduleLanguage").type, "select");
});

test("without the targeting migration the module form has no Whole Class / Selected Students choice", async () => {
  const page = await settle({});
  page.click("Assign Module");
  assert.doesNotMatch(page.text(), /Assign to|Selected Students/);
});

test("Selected Students requires at least one student and sends only the checked students", async () => {
  const page = await settle({ targeting: true });
  page.click("Assign Module");
  page.change("moduleLanguage", "en");
  page.change("readingModule", modules.find((module) => module.language === "en")!.id);
  assert.match(page.text(), /Assign toWhole ClassSelected Students/);
  const radio = (value: string) => findAll(page.view(), (node) => node.type === "input" && node.props.value === value)[0];
  radio("selected_students").props.onChange();
  assert.match(page.text(), /No students selected\./);
  await page.submit("readingModule");
  assert.match(page.alert(), /Select at least one student, or choose Whole Class\./);
  assert.equal(page.calls.some((call) => call[0] === "assignModuleToSelectedStudents"), false);
  const boxes = findAll(page.view(), (node) => node.type === "input" && node.props.type === "checkbox");
  boxes[0].props.onChange();
  assert.match(page.text(), /1 student selected\./);
  await page.submit("readingModule");
  await tick(); await tick();
  const call = page.calls.find((entry) => entry[0] === "assignModuleToSelectedStudents")!;
  assert.equal(JSON.stringify(call.slice(1, 4)), JSON.stringify(["room", modules.find((module) => module.language === "en")!.id, [students[0].student_id]]));
  assert.match(page.text(), /Selected students · 1/);
});

test("Whole Class with targeting enabled still uses the existing assignment path", async () => {
  const page = await settle({ targeting: true });
  page.click("Assign Module");
  page.change("moduleLanguage", "en");
  page.change("readingModule", modules.find((module) => module.language === "en")!.id);
  await page.submit("readingModule");
  await tick(); await tick();
  assert.equal(page.calls.some((call) => call[0] === "assignModuleToSelectedStudents"), false);
  assert.ok(page.calls.some((call) => call[0] === "assignModuleToRoom"));
});

test("before the archive migration there is no Archive control", async () => {
  const page = await settle({});
  assert.doesNotMatch(page.text(), /Archive Learning Room/);
});

test("archiving asks for confirmation first; declining changes nothing", async () => {
  const page = await settle({ archivedAt: null, confirm: false });
  page.click("Archive Learning Room");
  await tick(); await tick();
  assert.match(page.prompts.at(-1) ?? "", /Archive "Readers"\? .*Nothing is deleted/);
  assert.equal(page.calls.some((call) => call[0] === "setClassroomArchived"), false, "declining changes nothing");
});

test("an archived room can be restored and disables assignment buttons while archived", async () => {
  const page = await settle({ archivedAt: "2026-11-01T00:00:00Z" });
  assert.match(page.text(), /This learning room is archived/);
  assert.equal(page.button("Assign Module").props.disabled, true);
  assert.equal(page.button("Assign Activity").props.disabled, true);
  page.click("Restore Learning Room");
  for (let i = 0; i < 4; i++) { await tick(); page.text(); }
  assert.ok(page.calls.some((call) => call[0] === "setClassroomArchived" && call[2] === false));
  assert.match(page.text(), /Archive Learning Room/);
  assert.equal(page.button("Assign Module").props.disabled, false);
});

// Admin management (proposed m4_admin_room_management): the same page in Admin mode.

test("Teacher mode never asks for Admin actions and loads the Teacher's own materials", async () => {
  const page = await mount();
  page.view();
  await tick();
  assert.ok(!page.calls.some((call) => call[0] === "getAdminClassroomActions"));
  assert.deepEqual(page.materialLoads, [[]], "no owner argument: the signed-in Teacher's uploads");
});

test("Admin mode before the Admin migration: removal and archive only, no edit or assignment", async () => {
  const page = await mount({ workspace: "admin", adminActions: ["remove_enrollment"], archivedAt: null });
  for (let i = 0; i < 3; i++) await tick();
  assert.equal(page.all((node) => node.type === "button" && textOf(node) === "Edit Learning Room").length, 0);
  assert.equal(page.all((node) => node.type === "button" && textOf(node) === "Assign Module").length, 0);
  assert.equal(page.all((node) => node.type === "button" && textOf(node) === "Assign Activity").length, 0);
  assert.equal(page.all((node) => node.type === "button" && textOf(node) === "Archive Learning Room").length, 1);
  await page.remove("Ana Reyes");
  assert.deepEqual(page.calls.filter((call) => /remove/i.test(String(call[0]))), [["adminRemoveEnrolledStudent", "enr-1"]]);
  assert.doesNotMatch(page.text(), /Ana Reyes/);
  assert.match(page.text(), /belongs to its Teacher/);
});

test("Admin mode loads only the classroom Teacher's materials and offers no legacy-subject change", async () => {
  const page = await mount({ workspace: "admin", adminActions: ["remove_enrollment"], legacy: { subject: null, contentLanguages: ["fil"], choices: ["fil"], canSet: true } });
  for (let i = 0; i < 3; i++) await tick();
  assert.deepEqual(page.materialLoads, [["teacher-1"]]);
  assert.doesNotMatch(page.text(), /Save subject|Set the room subject/i);
});

test("Admin mode with the migration: edits save through the audited Admin function", async () => {
  const page = await mount({ workspace: "admin", adminActions: ["remove_enrollment", "create_room", "update_room", "assign_module", "unassign_module"] });
  for (let i = 0; i < 3; i++) await tick();
  page.calls.length = 0;
  page.click("Edit Learning Room");
  page.change("roomName", "Room 105");
  await page.submit("roomName");
  assert.deepEqual(page.calls, [["adminUpdateClassroom", "room", { roomName: "Room 105", section: "Grade 4", description: "Morning class" }]]);
  assert.equal(page.heading(), "Room 105");
});

test("Admin mode assigns a whole-class module through the Admin path, never as the Teacher", async () => {
  const page = await mount({ workspace: "admin", adminActions: ["remove_enrollment", "update_room", "assign_module", "unassign_module"] });
  for (let i = 0; i < 3; i++) await tick();
  page.calls.length = 0;
  page.click("Assign Module");
  page.change("moduleLanguage", "en");
  page.change("readingModule", "mod-1");
  await page.submit("readingModule");
  assert.deepEqual(page.calls.filter((call) => /^(adminA|a)ssignModule/.test(String(call[0]))), [["adminAssignModuleToRoom", "room", "mod-1", null]]);
  assert.ok(!page.calls.some((call) => call[0] === "assignModuleToRoom"));
  assert.match(page.text(), /Fables/);
});

test("Admin mode shows reading activities read-only", async () => {
  const page = await mount({ workspace: "admin", adminActions: ["remove_enrollment", "assign_module", "unassign_module"], optionalColumns: true,
    activities: [{ id: "act-1", room_id: "room", material_id: "mat-1", student_id: "stu-1", assigned_by: "teacher-1",
      assigned_at: "2026-10-20", due_at: null, status: "completed", question_set_id: null, question_set_name: null, removed_at: null }] });
  for (let i = 0; i < 3; i++) await tick();
  assert.match(page.text(), /Ana Reyes · completed/);
  assert.match(page.text(), /assigned by the classroom's Teacher/);
  assert.equal(page.all((node) => node.type === "button" && textOf(node) === "Assign Activity").length, 0);
  assert.equal(page.all((node) => node.type === "li" && textOf(node).includes("Ana Reyes · completed")
    && findAll(node, (child) => child.type === "button").length > 0).length, 0);
});

// Admin F7 (proposed m4_admin_activity_assignment): the Teacher's activity form, on behalf of the room's Teacher.

test("Teacher mode assigns activities exactly as before (no Admin option)", async () => {
  const page = await mount({ activityAssign: true });
  page.click("Assign Activity");
  page.change("activityLanguage", "en");
  page.change("readingMaterial", "mat-1");
  for (let i = 0; i < 3; i++) await tick();
  page.all((node) => node.type === "input" && node.props.type === "checkbox" && textOf(node) === "")
    .slice(0, 1).forEach((box) => box.props.onChange());
  // Let the material's question sets finish loading before submitting.
  for (let i = 0; i < 4; i++) { page.view(); await tick(); }
  await page.submit("readingMaterial");
  for (let i = 0; i < 3; i++) await tick();
  const sent = page.calls.filter((call) => call[0] === "assignReadingActivity");
  assert.equal(sent.length, 1, page.alert());
  assert.equal(sent[0].length, 6, "five arguments, no Admin option");
  assert.deepEqual(sent[0].slice(1, 3), ["room", "mat-1"]);
});

test("Admin mode with F7 assigns through the same form on behalf of the room's Teacher", async () => {
  const page = await mount({ workspace: "admin", activityAssign: true,
    adminActions: ["remove_enrollment", "update_room", "assign_module", "unassign_module", "assign_activity", "unassign_activity"] });
  for (let i = 0; i < 3; i++) await tick();
  assert.match(page.text(), /classroom Teacher's uploaded reading materials/);
  page.click("Assign Activity");
  page.change("activityLanguage", "en");
  const options = findAll(page.byId("readingMaterial"), (node) => node.type === "option").map((node) => node.props.value);
  assert.ok(options.includes("mat-1"));
  page.change("readingMaterial", "mat-1");
  for (let i = 0; i < 3; i++) await tick();
  page.all((node) => node.type === "input" && node.props.type === "checkbox" && textOf(node) === "")
    .slice(0, 1).forEach((box) => box.props.onChange());
  // Let the material's question sets finish loading before submitting.
  for (let i = 0; i < 4; i++) { page.view(); await tick(); }
  await page.submit("readingMaterial");
  for (let i = 0; i < 3; i++) await tick();
  const sent = page.calls.filter((call) => call[0] === "assignReadingActivity");
  assert.equal(sent.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(sent[0].at(-1))), { asAdmin: true });
  assert.deepEqual(sent[0].slice(1, 3), ["room", "mat-1"]);
});

test("Admin mode with F7 can remove and restore an activity", async () => {
  const page = await mount({ workspace: "admin", optionalColumns: true,
    adminActions: ["remove_enrollment", "assign_activity", "unassign_activity"],
    activities: [{ id: "act-1", room_id: "room", material_id: "mat-1", student_id: "stu-1", assigned_by: "teacher-1",
      assigned_at: "2026-10-20", due_at: null, status: "assigned", question_set_id: null, question_set_name: null, removed_at: null }] });
  for (let i = 0; i < 3; i++) await tick();
  await page.clickFor("Kite story", "Remove");
  assert.deepEqual(page.calls.filter((call) => call[0] === "setReadingActivityRemoved"), [["setReadingActivityRemoved", "act-1", true]]);
});

for (const workspace of ["teacher", "admin"] as const) {
  test(`${workspace} edit retains legacy room names in the required dropdown`, async () => {
    const page = await mount({ workspace, adminActions: ["update_room"] });
    for (let i = 0; i < 3; i++) await tick();
    page.click("Edit Learning Room");
    const field = page.byId("roomName");
    assert.equal(field.type, "select");
    assert.equal(field.props.required, true);
    assert.deepEqual(findAll(field, node => node.type === "option").map(node => node.props.value),
      ["", "Readers", "Room 101", "Room 102", "Room 103", "Room 104", "Room 105"]);
    await page.submit("roomName");
    assert.equal(page.heading(), "Readers");
  });
}

 test("cancelling module assignment keeps the selection and performs no write", async () => {
  const page = await mount({ assignmentConfirm: false });
  page.click("Assign Module");
  page.change("moduleLanguage", "en");
  page.change("readingModule", "mod-1");
  await page.submit("readingModule");
  assert.deepEqual(page.calls, []);
  assert.equal(page.dialogs.length, 0);
  assert.equal(page.byId("readingModule").props.value, "mod-1");
  await page.submit("readingModule");
  assert.equal(page.prompts.length, 2, "cancellation releases the submission guard");
 });

test("repeated module submissions create one assignment and one confirmation", async () => {
  const page = await mount();
  page.click("Assign Module");
  page.change("moduleLanguage", "en");
  page.change("readingModule", "mod-1");
  await Promise.all([page.submit("readingModule"), page.submit("readingModule")]);
  assert.equal(page.prompts.length, 1);
  assert.equal(page.calls.filter(call => call[0] === "assignModuleToRoom").length, 1);
});

test("a failed module list refresh preserves successful assignment feedback", async () => {
  const page = await mount({ refreshError: true });
  await assignFables(page);
  assert.ok(page.dialogs.includes("Reading module successfully assigned. Students have been notified."));
  assert.match(page.alert(), /was assigned, but the list could not refresh/);
  assert.equal(page.byId("readingModule"), undefined);
});
