import { useState } from 'react';
import { Platform, Text } from 'react-native';
import { ApiError } from '@/api/client';
import { AdminRelease, adminReleasesApi, updatesApi } from '@/api/endpoints';
import { saveRemote } from '@/api/remote-file';
import { Button } from '@/components/Button';
import { confirm } from '@/lib/confirm';
import { releaseStyles as s } from './ReleaseCard';

export interface ReleaseActionContext {
  run: (fn: () => Promise<unknown>, done?: string) => Promise<void>;
  publish: (r: AdminRelease, mandatory: boolean) => Promise<void>;
  /** Why an archived build can't go back to "new" (null = it can). */
  restoreBlocker: (r: AdminRelease) => string | null;
}

/** The buttons for a build, by its state. */
export function ReleaseActions({ r, ctx }: { r: AdminRelease; ctx: ReleaseActionContext }) {
  const { run, publish } = ctx;
  const usable = r.hasFile && r.signed;
  const [saving, setSaving] = useState(false);

  // In the browser: the file itself, for a first install by hand (only the owner gets it).
  const download = Platform.OS === 'web' && usable && (
    <Button
      title="تنزيل التطبيق"
      icon="download-outline"
      style={s.full}
      loading={saving}
      onPress={async () => {
        setSaving(true);
        await run(async () => {
          const saved = await saveRemote(updatesApi.apkPath(r.id), `Kayf-${r.versionName}.apk`);
          if (!saved) throw new ApiError(0, 'DOWNLOAD_FAILED');
        }, 'نزل الملف. افتحه من التنزيلات.');
        setSaving(false);
      }}
    />
  );

  if (r.status === 'published') {
    return (
      <>
        <Button
          title={r.mandatory ? 'اجعلها اختيارية' : 'اجعلها إجبارية'}
          variant="secondary"
          style={s.flex}
          disabled={!r.mandatory && !r.ownerVerifiedAt}
          onPress={() => run(() => adminReleasesApi.setMandatory(r.id, !r.mandatory))}
        />
        <Button
          title="إيقاف"
          variant="danger"
          style={s.flex}
          onPress={async () => {
            const ok = await confirm('إيقاف النسخة', 'لن تُعرض على الأعضاء بعد الآن. من ثبّتها تبقى عنده.', [
              { label: 'إيقاف', value: 'yes', destructive: true },
            ]);
            if (ok === 'yes') await run(() => adminReleasesApi.withdraw(r.id));
          }}
        />
      </>
    );
  }

  if (r.status === 'testing') {
    return (
      <>
        {download}
        {!r.ownerVerifiedAt && (
          <Text style={s.hint}>افتح «كيف» من جوالك وثبّت التحديث. بعد ما يشتغل، يفتح النشر الإجباري تلقائياً.</Text>
        )}
        <Button title="نشر اختياري" style={s.flex} onPress={() => publish(r, false)} />
        <Button
          title="نشر إجباري"
          variant="danger"
          style={s.flex}
          disabled={!r.ownerVerifiedAt}
          onPress={() => publish(r, true)}
        />
        <Button title="إلغاء التجربة" variant="ghost" onPress={() => run(() => adminReleasesApi.withdraw(r.id))} />
      </>
    );
  }

  if (r.status === 'draft') {
    return (
      <>
        {download}
        {/* A newer test replaces the one in testing (that one goes to the archive). */}
        <Button
          title="نشر تجريبي للمالك"
          icon="flask-outline"
          style={s.full}
          disabled={!usable}
          onPress={() => run(() => adminReleasesApi.test(r.id), 'وصلت لجوالك فقط. افتح التطبيق وثبّتها.')}
        />
        <Button
          title="نشر اختياري"
          variant="secondary"
          style={s.flex}
          disabled={!usable}
          onPress={() => publish(r, false)}
        />
        <Button
          title="نشر إجباري"
          variant="danger"
          style={s.flex}
          disabled={!usable || !r.ownerVerifiedAt}
          onPress={() => publish(r, true)}
        />
      </>
    );
  }

  // Archived or withdrawn.
  const why = ctx.restoreBlocker(r);
  return (
    <>
      {why && <Text style={s.hint}>{why}</Text>}
      <Button
        title="استعادة"
        icon="arrow-undo-outline"
        variant="secondary"
        style={s.flex}
        disabled={!!why}
        onPress={() => run(() => adminReleasesApi.restore(r.id), 'رجعت النسخة إلى «جديدة».')}
      />
      <Button
        title="حذف"
        icon="trash-outline"
        variant="danger"
        style={s.flex}
        onPress={async () => {
          const ok = await confirm('حذف النسخة', `حذف ${r.versionName} من الأرشيف؟ من ثبّتها تبقى عنده وتشتغل عادي.`, [
            { label: 'حذف', value: 'yes', destructive: true },
          ]);
          if (ok === 'yes') await run(() => adminReleasesApi.remove(r.id));
        }}
      />
    </>
  );
}
