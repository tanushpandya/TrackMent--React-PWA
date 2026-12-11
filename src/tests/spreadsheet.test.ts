import { describe, expect, it } from 'vitest';
import { sanitizeCsvCell, sanitizeSpreadsheetText } from '../utils/spreadsheet';

describe('Spreadsheet sanitization (CWE-1236 protection)', () => {
  it('prefixes dangerous formula trigger characters with single quote', () => {
    expect(sanitizeSpreadsheetText('=CMD|"/C calc"!A0')).toBe('\'=CMD|"/C calc"!A0');
    expect(sanitizeSpreadsheetText('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)");
    expect(sanitizeSpreadsheetText('-2+3')).toBe("'-2+3");
    expect(sanitizeSpreadsheetText('@SUM(1,1)')).toBe("'@SUM(1,1)");
    expect(sanitizeSpreadsheetText('\tIMPORTXML()')).toBe("'\tIMPORTXML()");
    expect(sanitizeSpreadsheetText('\rHYPERLINK()')).toBe("'\rHYPERLINK()");
  });

  it('leaves safe values intact and handles null/undefined cleanly', () => {
    expect(sanitizeSpreadsheetText('1RV24CS001')).toBe('1RV24CS001');
    expect(sanitizeSpreadsheetText(180)).toBe('180');
    expect(sanitizeSpreadsheetText(null)).toBe('');
    expect(sanitizeSpreadsheetText(undefined)).toBe('');
  });

  it('neutralizes triggers and escapes RFC 4180 quotes in CSV cells', () => {
    expect(sanitizeCsvCell('=1+1')).toBe('"\'=1+1"');
    expect(sanitizeCsvCell('Team "Alpha", CSE')).toBe('"Team ""Alpha"", CSE"');
    expect(sanitizeCsvCell('@"evil"')).toBe('"\'@""evil"""');
  });
});
