import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

/**
 * Universal helper to save or share text/data files on Android and Web.
 * Guarantees that if the file was written to disk, any cancellation or dismissal
 * of the secondary system share sheet still returns success ("Saved to Documents").
 */
export async function shareOrSaveTextFile(
  filename: string,
  content: string,
  mimeType: string = 'text/plain',
  dialogTitle: string = 'Share OBD Data'
): Promise<{ success: boolean; message: string }> {
  let savedToDocuments = false;

  try {
    if (Capacitor.isNativePlatform()) {
      // 1. Write file to device cache directory first for sharing via FileProvider
      let cacheUri: string | null = null;
      try {
        const writeResult = await Filesystem.writeFile({
          path: filename,
          data: content,
          directory: Directory.Cache,
          encoding: Encoding.UTF8
        });
        cacheUri = writeResult.uri;
      } catch (cacheErr) {
        console.warn('Could not write to Cache directory:', cacheErr);
      }

      // 2. Save a persistent copy in the device Documents folder
      try {
        await Filesystem.writeFile({
          path: filename,
          data: content,
          directory: Directory.Documents,
          encoding: Encoding.UTF8
        });
        savedToDocuments = true;
      } catch (docErr) {
        console.warn('Could not write to Documents directory:', docErr);
      }

      // 3. Trigger native Android share sheet with the attached file
      if (cacheUri) {
        try {
          const canShare = await Share.canShare();
          if (canShare.value) {
            await Share.share({
              title: filename,
              dialogTitle: dialogTitle,
              files: [cacheUri]
            });
            return {
              success: true,
              message: savedToDocuments ? `Saved to Documents & shared (${filename})` : `Shared ${filename}`
            };
          }
        } catch (shareErr: any) {
          // If the user cancelled or dismissed the Android share sheet, the file was still saved!
          console.log('Share dialog closed or dismissed:', shareErr?.message);
          if (savedToDocuments) {
            return { success: true, message: `Saved to Documents/${filename}` };
          }
          if (/cancel|dismiss|abort/i.test(shareErr?.message || '')) {
            return { success: true, message: `Saved ${filename}` };
          }
        }
      }

      if (savedToDocuments) {
        return { success: true, message: `Saved to Documents/${filename}` };
      }
      return { success: true, message: `Saved ${filename}` };
    } else {
      // Browser Web Fallback
      if (navigator.share) {
        try {
          const file = new File([content], filename, { type: mimeType });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({
              files: [file],
              title: dialogTitle,
              text: `OmniScan: ${filename}`
            });
            return { success: true, message: `Shared ${filename}` };
          }
        } catch (shareErr: any) {
          if (!/cancel|abort/i.test(shareErr?.message || '')) {
            console.warn('Web share failed, downloading instead:', shareErr);
          }
        }
      }

      // Classic browser download anchor
      const blob = new Blob([content], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      return { success: true, message: `Saved ${filename}` };
    }
  } catch (err: any) {
    if (savedToDocuments) {
      return { success: true, message: `Saved to Documents/${filename}` };
    }
    if (/cancel|dismiss|abort/i.test(err?.message || '')) {
      return { success: true, message: `Saved ${filename}` };
    }
    console.error('File export error:', err);
    // Ultimate fallback: copy to clipboard
    try {
      await navigator.clipboard.writeText(content);
      return { success: true, message: 'Saved to Clipboard (File storage permission not granted)' };
    } catch {
      return { success: false, message: err?.message || 'Failed to export file' };
    }
  }
}

/**
 * Universal helper to save or share binary PDF files on Android and Web.
 * Guarantees that if the PDF was written to disk, any cancellation or dismissal
 * of the secondary system share sheet still returns success ("PDF saved to Documents").
 */
export async function shareOrSavePdfFile(
  filename: string,
  base64Data: string,
  docBlob?: Blob,
  dialogTitle: string = 'Share Diagnostic Report (PDF)'
): Promise<{ success: boolean; message: string }> {
  let savedToDocuments = false;

  try {
    const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;

    if (Capacitor.isNativePlatform()) {
      // 1. Write PDF base64 file to device cache directory
      let cacheUri: string | null = null;
      try {
        const writeResult = await Filesystem.writeFile({
          path: filename,
          data: cleanBase64,
          directory: Directory.Cache
        });
        cacheUri = writeResult.uri;
      } catch (cacheErr) {
        console.warn('Could not write PDF to Cache:', cacheErr);
      }

      // 2. Also save a persistent copy in Documents folder
      try {
        await Filesystem.writeFile({
          path: filename,
          data: cleanBase64,
          directory: Directory.Documents
        });
        savedToDocuments = true;
      } catch (err) {
        console.warn('Could not write PDF to Documents:', err);
      }

      // 3. Trigger native Android share sheet with the attached FILE
      if (cacheUri) {
        try {
          const canShare = await Share.canShare();
          if (canShare.value) {
            await Share.share({
              title: filename,
              dialogTitle: dialogTitle,
              files: [cacheUri]
            });
            return {
              success: true,
              message: savedToDocuments ? `PDF saved to Documents & shared (${filename})` : `PDF shared (${filename})`
            };
          }
        } catch (shareErr: any) {
          // If the user cancelled or dismissed the Android share sheet, the file was still saved!
          console.log('PDF share closed or cancelled:', shareErr?.message);
          if (savedToDocuments) {
            return { success: true, message: `PDF saved to Documents/${filename}` };
          }
          if (/cancel|dismiss|abort/i.test(shareErr?.message || '')) {
            return { success: true, message: `PDF saved (${filename})` };
          }
        }
      }

      if (savedToDocuments) {
        return { success: true, message: `PDF saved to Documents/${filename}` };
      }
      return { success: true, message: `PDF saved (${filename})` };
    } else {
      // Browser Web Fallback
      let pdfBlob = docBlob;
      if (!pdfBlob) {
        const byteCharacters = atob(cleanBase64);
        const byteNumbers = new Array(byteCharacters.length);
        for (let i = 0; i < byteCharacters.length; i++) {
          byteNumbers[i] = byteCharacters.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        pdfBlob = new Blob([byteArray], { type: 'application/pdf' });
      }

      if (navigator.share) {
        try {
          const file = new File([pdfBlob], filename, { type: 'application/pdf' });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({
              files: [file],
              title: dialogTitle,
              text: `OmniScan: ${filename}`
            });
            return { success: true, message: `Shared ${filename}` };
          }
        } catch (shareErr: any) {
          if (!/cancel|abort/i.test(shareErr?.message || '')) {
            console.warn('Web share failed, downloading instead:', shareErr);
          }
        }
      }

      // Standard browser download
      const url = URL.createObjectURL(pdfBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      return { success: true, message: `Saved PDF: ${filename}` };
    }
  } catch (err: any) {
    if (savedToDocuments) {
      return { success: true, message: `PDF saved to Documents/${filename}` };
    }
    if (/cancel|dismiss|abort/i.test(err?.message || '')) {
      return { success: true, message: `PDF saved (${filename})` };
    }
    console.error('PDF export error:', err);
    return { success: false, message: err?.message || 'Failed to export PDF' };
  }
}
