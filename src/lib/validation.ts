export const USERNAME_REGEX = /^[A-Za-z0-9_.-]{3,24}$/;
export const TRACKER_OWNER_MAX_LENGTH = 60;
export const DESCRIPTION_MAX_LENGTH = 160;
export const NOTES_MAX_LENGTH = 500;
export const CATEGORY_MAX_LENGTH = 48;
export const TRACKING_MAX_LENGTH = 64;

export interface UsernameValidationResult {
  valid: boolean;
  trimmed: string;
  normalized: string;
  error?: string;
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function validateUsername(raw: unknown): UsernameValidationResult {
  if (typeof raw !== 'string') {
    return { valid: false, trimmed: '', normalized: '', error: 'Username is required.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, trimmed: '', normalized: '', error: 'Username is required.' };
  }
  if (trimmed.length < 3 || trimmed.length > 24) {
    return {
      valid: false,
      trimmed,
      normalized: trimmed.toLowerCase(),
      error: 'Username must be between 3 and 24 characters.',
    };
  }
  if (!USERNAME_REGEX.test(trimmed)) {
    return {
      valid: false,
      trimmed,
      normalized: trimmed.toLowerCase(),
      error: 'Username may only contain letters, numbers, underscores (_), dots (.), and hyphens (-).',
    };
  }
  return {
    valid: true,
    trimmed,
    normalized: trimmed.toLowerCase(),
  };
}

export interface PasswordValidationResult {
  valid: boolean;
  error?: string;
}

export function validatePassword(raw: unknown): PasswordValidationResult {
  if (typeof raw !== 'string') {
    return { valid: false, error: 'Password is required.' };
  }
  if (raw.length < 8) {
    return { valid: false, error: 'Password must be at least 8 characters long.' };
  }
  if (raw.length > 128) {
    return { valid: false, error: 'Password must be 128 characters or fewer.' };
  }
  const hasLetter = /[A-Za-z]/.test(raw);
  const hasDigit = /\d/.test(raw);
  if (raw.length < 12 && (!hasLetter || !hasDigit)) {
    return {
      valid: false,
      error: 'Use at least 8 characters with both a letter and a number (or any 12+ character passphrase).',
    };
  }
  return { valid: true };
}

export function validateTrackerOwnerName(raw: unknown): {
  valid: boolean;
  trimmed: string;
  error?: string;
} {
  if (typeof raw !== 'string') {
    return { valid: false, trimmed: '', error: 'Tracker Owner name is required.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, trimmed: '', error: 'Tracker Owner name cannot be empty.' };
  }
  if (trimmed.length > TRACKER_OWNER_MAX_LENGTH) {
    return {
      valid: false,
      trimmed,
      error: `Tracker Owner name must be ${TRACKER_OWNER_MAX_LENGTH} characters or fewer.`,
    };
  }
  return { valid: true, trimmed };
}
