import React, { useState, useRef } from 'react';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Loader2, Upload, Trash2, Stamp, PenTool } from 'lucide-react';
import { toast } from 'sonner';
import { logBrandingChanged } from '@/lib/systemAudit';
import { uploadPublicFile } from '@/lib/fileUpload';

/**
 * BrandingCard — upload/preview/replace/remove school signature & stamp images.
 * Images are stored as file URLs in SchoolSettings (same pattern as school_logo).
 * School isolation is enforced by the data proxy (school_id auto-injected) + RLS.
 */
export default function BrandingCard({ settings, settingsId, onSaved }) {
  const { currentUser } = useSchoolAuth();
  const [uploadingSig, setUploadingSig] = useState(false);
  const [uploadingStamp, setUploadingStamp] = useState(false);
  const sigInputRef = useRef(null);
  const stampInputRef = useRef(null);

  const schoolIdentifier = currentUser?.school_identifier;

  const validateImage = (file) => {
    if (!file) return false;
    const ok = file.type === 'image/jpeg' || file.type === 'image/jpg' || file.name?.match(/\.(jpe?g)$/i);
    if (!ok) {
      toast.error('Please upload a JPEG or JPG image');
      return false;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error('Image must be under 2MB');
      return false;
    }
    return true;
  };

  const persist = async (field, url) => {
    try {
      if (settingsId) {
        await base44.entities.SchoolSettings.update(settingsId, { [field]: url });
      } else {
        await base44.entities.SchoolSettings.create({ [field]: url });
      }
      await logBrandingChanged(currentUser, field === 'school_signature_url' ? 'signature' : 'stamp', 'uploaded', schoolIdentifier);
      onSaved?.();
    } catch (err) {
      toast.error('Could not save — please try again');
      console.error(err);
    }
  };

  const removeAsset = async (field) => {
    try {
      if (settingsId) {
        await base44.entities.SchoolSettings.update(settingsId, { [field]: null });
      }
      await logBrandingChanged(currentUser, field === 'school_signature_url' ? 'signature' : 'stamp', 'removed', schoolIdentifier);
      onSaved?.();
      toast.success('Removed');
    } catch (err) {
      toast.error('Could not remove — please try again');
    }
  };

  const handleUpload = async (e, field, setUploading) => {
    const file = e.target.files[0];
    e.target.value = ''; // allow re-uploading same file
    if (!validateImage(file)) return;
    setUploading(true);
    try {
      const { file_url } = await uploadPublicFile(file, { maxBytes: 2 * 1024 * 1024, imageOnly: true });
      await persist(field, file_url);
      toast.success(field === 'school_signature_url' ? 'Signature uploaded' : 'Stamp uploaded');
    } catch (err) {
      toast.error(err?.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <PenTool className="w-4 h-4" />School Signature & Stamp
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <p className="text-xs text-muted-foreground">
          Upload scanned JPEG images of the principal's signature and the official school stamp.
          These appear automatically on every report card. School A's images never appear on School B's reports.
        </p>

        {/* Signature */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-medium">
            <PenTool className="w-4 h-4 text-primary" /> Authorized Signature
          </div>
          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4">
            <div className="w-full sm:w-40 h-20 rounded-xl border border-border bg-muted/30 flex items-center justify-center overflow-hidden shrink-0">
              {settings?.school_signature_url ? (
                <img src={settings.school_signature_url} alt="Signature" className="max-w-full max-h-full object-contain" />
              ) : (
                <span className="text-xs text-muted-foreground text-center px-2">No signature uploaded</span>
              )}
            </div>
            <div className="flex flex-col gap-2 w-full sm:w-auto">
              <input ref={sigInputRef} type="file" accept=".jpg,.jpeg,image/jpeg" className="hidden"
                onChange={(e) => handleUpload(e, 'school_signature_url', setUploadingSig)} />
              <Button variant="outline" size="sm" disabled={uploadingSig} className="w-full sm:w-auto"
                onClick={() => sigInputRef.current?.click()}>
                {uploadingSig ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Upload className="w-4 h-4 mr-2" />}
                {settings?.school_signature_url ? 'Replace Signature' : 'Upload Signature'}
              </Button>
              {settings?.school_signature_url && (
                <Button variant="outline" size="sm" className="w-full sm:w-auto" onClick={() => removeAsset('school_signature_url')}>
                  <Trash2 className="w-4 h-4 mr-2" /> Remove
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Stamp */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Stamp className="w-4 h-4 text-primary" /> School Stamp / Seal
          </div>
          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4">
            <div className="w-full sm:w-40 h-20 rounded-xl border border-border bg-muted/30 flex items-center justify-center overflow-hidden shrink-0">
              {settings?.school_stamp_url ? (
                <img src={settings.school_stamp_url} alt="Stamp" className="max-w-full max-h-full object-contain" />
              ) : (
                <span className="text-xs text-muted-foreground text-center px-2">No school stamp uploaded</span>
              )}
            </div>
            <div className="flex flex-col gap-2 w-full sm:w-auto">
              <input ref={stampInputRef} type="file" accept=".jpg,.jpeg,image/jpeg" className="hidden"
                onChange={(e) => handleUpload(e, 'school_stamp_url', setUploadingStamp)} />
              <Button variant="outline" size="sm" disabled={uploadingStamp} className="w-full sm:w-auto"
                onClick={() => stampInputRef.current?.click()}>
                {uploadingStamp ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Upload className="w-4 h-4 mr-2" />}
                {settings?.school_stamp_url ? 'Replace Stamp' : 'Upload Stamp'}
              </Button>
              {settings?.school_stamp_url && (
                <Button variant="outline" size="sm" className="w-full sm:w-auto" onClick={() => removeAsset('school_stamp_url')}>
                  <Trash2 className="w-4 h-4 mr-2" /> Remove
                </Button>
              )}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}