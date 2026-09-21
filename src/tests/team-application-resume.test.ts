import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  slugifyFullName,
  resumeFileExtension,
  resumeDisposition,
  createResumeAccessToken,
  verifyResumeAccessToken,
  isValidApplicationId,
} from '../lib/team-application-resume';

const SECRET = 'test-secret-for-resume-access-tokens';
const VALID_UUID = 'bbc9a02d-f711-4303-87bf-96af85ea4295';
const NOW = 1_800_000_000_000;

describe('team-application-resume helpers', () => {
  it('slugifies full names into safe resume filename bases', () => {
    assert.equal(slugifyFullName('Abhishek Chauhan'), 'abhishek-chauhan');
    assert.equal(slugifyFullName('  John   Doe  '), 'john-doe');
    assert.equal(slugifyFullName('Priya K. Sharma'), 'priya-k-sharma');
    assert.equal(slugifyFullName('O\'Brien'), 'o-brien');
    assert.equal(slugifyFullName('Résumé'), 'resume');
    assert.equal(slugifyFullName(''), 'resume');
    assert.equal(slugifyFullName('   '), 'resume');
  });

  it('extracts the resume file extension with a safe fallback', () => {
    assert.equal(resumeFileExtension('resume.PDF'), 'pdf');
    assert.equal(resumeFileExtension('cv.docx'), 'docx');
    assert.equal(resumeFileExtension('noext'), 'pdf');
    assert.equal(resumeFileExtension(null), 'pdf');
  });

  it('serves PDFs inline for view mode and as attachments for download mode', () => {
    const view = resumeDisposition({ mode: 'view', fullName: 'Abhishek Chauhan', originalFileName: 'resume.pdf' });
    assert.equal(view.contentDisposition, 'inline');
    assert.equal(view.contentType, 'application/pdf');

    const download = resumeDisposition({ mode: 'download', fullName: 'Abhishek Chauhan', originalFileName: 'resume.pdf' });
    assert.match(download.contentDisposition, /^attachment; filename="abhishek-chauhan-resume\.pdf"$/);
    assert.equal(download.contentType, 'application/pdf');
  });

  it('never inlines DOCX — always attachment', () => {
    const view = resumeDisposition({ mode: 'view', fullName: 'John Doe', originalFileName: 'cv.docx' });
    assert.match(view.contentDisposition, /^attachment; filename="john-doe-resume\.docx"$/);
    assert.equal(view.contentType, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  });

  it('creates and verifies a valid resume access token round-trip', () => {
    const { token } = createResumeAccessToken(VALID_UUID, NOW, SECRET);
    assert.equal(verifyResumeAccessToken(VALID_UUID, token, NOW, SECRET), true);
  });

  it('rejects tampered, replayed-for-another-id, malformed, and expired tokens', () => {
    const { token } = createResumeAccessToken(VALID_UUID, NOW, SECRET);

    const tampered = token.slice(0, -1) + (token.endsWith('0') ? '1' : '0');
    assert.equal(verifyResumeAccessToken(VALID_UUID, tampered, NOW, SECRET), false);

    assert.equal(verifyResumeAccessToken('9a01fdda-4c24-4acb-af34-66eda12fca37', token, NOW, SECRET), false);

    assert.equal(verifyResumeAccessToken(VALID_UUID, 'not-a-token', NOW, SECRET), false);
    assert.equal(verifyResumeAccessToken(VALID_UUID, 'abc.def', NOW, SECRET), false);

    const oneWeekPlusOneSecond = NOW + (7 * 24 * 60 * 60 + 1) * 1000;
    assert.equal(verifyResumeAccessToken(VALID_UUID, token, oneWeekPlusOneSecond, SECRET), false);
  });

  it('validates application id shape', () => {
    assert.equal(isValidApplicationId(VALID_UUID), true);
    assert.equal(isValidApplicationId('not-a-uuid'), false);
    assert.equal(isValidApplicationId(''), false);
    assert.equal(isValidApplicationId('7651c4a6'), false);
  });
});