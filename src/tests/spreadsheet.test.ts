import { describe, expect, it } from 'vitest';
import {
  sanitizeCsvCell,
  sanitizeSpreadsheetCell,
  sanitizeSpreadsheetText,
} from '../utils/spreadsheet';

describe('Spreadsheet sanitization (CWE-1236 protection)', () => {
  it('prefixes dangerous formula trigger characters with single quote', () => {
    expect(sanitizeSpreadsheetCell('=CMD|"/C calc"!A0')).toBe('\'=CMD|"/C calc"!A0');
    expect(sanitizeSpreadsheetCell('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)");
    expect(sanitizeSpreadsheetCell('-2+3')).toBe("'-2+3");
    expect(sanitizeSpreadsheetCell('@SUM(1,1)')).toBe("'@SUM(1,1)");
    expect(sanitizeSpreadsheetCell('\tIMPORTXML()')).toBe("'\tIMPORTXML()");
    expect(sanitizeSpreadsheetCell('\rHYPERLINK()')).toBe("'\rHYPERLINK()");
    expect(sanitizeSpreadsheetCell('  =1+1')).toBe("'  =1+1");
    expect(sanitizeSpreadsheetCell(' +CMD()')).toBe("' +CMD()");
    expect(sanitizeSpreadsheetText('  @SUM(1,2)')).toBe("'  @SUM(1,2)");
  });

  it('leaves safe values intact and handles null/undefined cleanly', () => {
    expect(sanitizeSpreadsheetCell('1RV24CS001')).toBe('1RV24CS001');
    expect(sanitizeSpreadsheetCell(180)).toBe('180');
    expect(sanitizeSpreadsheetCell(null)).toBe('');
    expect(sanitizeSpreadsheetCell(undefined)).toBe('');
  });

  it('neutralizes triggers and escapes RFC 4180 quotes in CSV cells', () => {
    expect(sanitizeCsvCell('=1+1')).toBe('"\'=1+1"');
    expect(sanitizeCsvCell('  +1+1')).toBe('"\'  +1+1"');
    expect(sanitizeCsvCell('Team "Alpha", CSE')).toBe('"Team ""Alpha"", CSE"');
    expect(sanitizeCsvCell('@"evil"')).toBe('"\'@""evil"""');
  });
});
