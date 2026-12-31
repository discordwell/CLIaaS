import { readJsonlFile, writeJsonlFile } from './jsonl-store';

// ---- Types ----

export interface CustomField {
  id: string;
  name: string;
  key: string;
  type: 'text' | 'number' | 'select' | 'checkbox' | 'date';
  required: boolean;
  options: string[];
  conditions: Record<string, unknown>;
  sortOrder: number;
  createdAt: string;
}

export interface CustomForm {
  id: string;
  name: string;
  fields: string[];
  ticketType: string;
  createdAt: string;
}

// ---- JSONL persistence ----

const FIELDS_FILE = 'custom-fields.jsonl';
const FORMS_FILE = 'custom-forms.jsonl';

function persistFields(): void {
  writeJsonlFile(FIELDS_FILE, fields);
}

function persistForms(): void {
  writeJsonlFile(FORMS_FILE, forms);
}

// ---- In-memory stores ----

const fields: CustomField[] = [];
const forms: CustomForm[] = [];
let defaultsLoaded = false;

function ensureDefaults(): void {
  if (defaultsLoaded) return;
  defaultsLoaded = true;

  // Try loading from persisted JSONL files
  const savedFields = readJsonlFile<CustomField>(FIELDS_FILE);
  const savedForms = readJsonlFile<CustomForm>(FORMS_FILE);

  if (savedFields.length > 0 || savedForms.length > 0) {
    fields.push(...savedFields);
    forms.push(...savedForms);
    return;
  }
}

// ---- Fields API ----

export function listFields(): CustomField[] {
  ensureDefaults();
  return [...fields].sort((a, b) => a.sortOrder - b.sortOrder);
}

export function createField(
  input: Omit<CustomField, 'id' | 'createdAt'>
): CustomField {
  ensureDefaults();
  const field: CustomField = {
    ...input,
    id: `cf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
  };
  fields.push(field);
  persistFields();
  return field;
}

export function updateField(
  id: string,
  updates: Partial<Omit<CustomField, 'id' | 'createdAt'>>
): CustomField | null {
  ensureDefaults();
  const idx = fields.findIndex((f) => f.id === id);
  if (idx === -1) return null;
  fields[idx] = { ...fields[idx], ...updates };
  persistFields();
  return fields[idx];
}

export function deleteField(id: string): boolean {
  ensureDefaults();
  const idx = fields.findIndex((f) => f.id === id);
  if (idx === -1) return false;
  fields.splice(idx, 1);
  persistFields();
  return true;
}

// ---- Forms API ----

export function listForms(): CustomForm[] {
  ensureDefaults();
  return [...forms];
}

export function createForm(
  input: Omit<CustomForm, 'id' | 'createdAt'>
): CustomForm {
  ensureDefaults();
  const form: CustomForm = {
    ...input,
    id: `form-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
  };
  forms.push(form);
  persistForms();
  return form;
}

export function deleteForm(id: string): boolean {
  ensureDefaults();
  const idx = forms.findIndex((f) => f.id === id);
  if (idx === -1) return false;
  forms.splice(idx, 1);
  persistForms();
  return true;
}

// ---- Validation ----

export function validateFieldValue(
  field: CustomField,
  value: unknown
): { valid: boolean; error?: string } {
  if (field.required && (value === undefined || value === null || value === '')) {
    return { valid: false, error: `${field.name} is required` };
  }

  if (value === undefined || value === null || value === '') {
    return { valid: true };
  }

  switch (field.type) {
    case 'text':
      if (typeof value !== 'string') {
        return { valid: false, error: `${field.name} must be a string` };
      }
      break;
    case 'number':
      if (typeof value !== 'number' || isNaN(value)) {
        return { valid: false, error: `${field.name} must be a number` };
      }
      break;
    case 'select':
      if (
        typeof value !== 'string' ||
        !field.options.includes(value)
      ) {
        return {
          valid: false,
          error: `${field.name} must be one of: ${field.options.join(', ')}`,
        };
      }
      break;
    case 'checkbox':
      if (typeof value !== 'boolean') {
        return { valid: false, error: `${field.name} must be a boolean` };
      }
      break;
    case 'date':
      if (typeof value !== 'string' || isNaN(Date.parse(value))) {
        return { valid: false, error: `${field.name} must be a valid date` };
      }
      break;
  }

  return { valid: true };
}
