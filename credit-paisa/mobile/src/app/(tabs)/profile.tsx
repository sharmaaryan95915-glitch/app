import Constants from 'expo-constants';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Alert, Platform, Pressable, Share, StyleSheet, View } from 'react-native';

import { Emblem } from '@/components/Logo';
import { Badge, Banner, Button, Card, Divider, Icon, Input, ListItem, Row, Screen, SectionTitle, Sheet, ToggleRow, Txt } from '@/components/ui';
import { LANGUAGES, useLang, useT } from '@/i18n';
import { track } from '@/lib/analytics';
import { api, ApiError } from '@/lib/api';
import { maskPhone } from '@/lib/format';
import { useApp } from '@/lib/store';
import { colors, radius } from '@/lib/theme';

/** Confirm with a native dialog on phones, window.confirm on the web. */
function confirm(message: string, ok: string, cancel: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(globalThis.confirm?.(message) ?? true);
  return new Promise((resolve) =>
    Alert.alert('Credit Paisa', message, [
      { text: cancel, style: 'cancel', onPress: () => resolve(false) },
      { text: ok, style: 'destructive', onPress: () => resolve(true) },
    ]),
  );
}

/** Tab 5: identity, language, reminder and WhatsApp consent, data rights, legal, logout. */
export default function Profile() {
  const t = useT();
  const lang = useLang();
  const customer = useApp((s) => s.customer);
  const config = useApp((s) => s.config);
  const handsFree = useApp((s) => s.handsFree);
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [nameOpen, setNameOpen] = useState(false);
  const [name, setName] = useState(customer?.name ?? '');
  const [busy, setBusy] = useState<string | null>(null);

  const guest = !customer || customer.is_guest;
  const consent = (k: string, fallback: boolean) => customer?.consents?.[k]?.granted ?? fallback;

  const fail = (e: unknown) =>
    setNotice({ tone: 'danger', text: (e as ApiError).isNetwork ? t('common.error_network') : (e as Error).message || t('common.error_generic') });

  const setConsent = async (key: 'reminders' | 'whatsapp', value: boolean) => {
    try {
      const { customer: c } = await api.updateMe({ consents: { [key]: value } });
      useApp.getState().setCustomer(c);
      track('consent_changed', { key, value });
    } catch (e) {
      fail(e);
    }
  };

  const saveName = async () => {
    setBusy('name');
    try {
      const { customer: c } = await api.updateMe({ name: name.trim() });
      useApp.getState().setCustomer(c);
      setNameOpen(false);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const exportData = async () => {
    setBusy('export');
    setNotice(null);
    try {
      const data = await api.exportData();
      const json = JSON.stringify(data, null, 2);
      if (Platform.OS === 'web') {
        const doc = (globalThis as { document?: any }).document;
        const blob = new Blob([json], { type: 'application/json' });
        const a = doc.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'credit-paisa-my-data.json';
        a.click();
      } else {
        await Share.share({ title: t('profile.export_title'), message: json });
      }
      setNotice({ tone: 'success', text: t('profile.export_done') });
      track('data_exported');
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const deleteAccount = async () => {
    if (!(await confirm(t('profile.delete_confirm'), t('profile.delete'), t('common.cancel')))) return;
    setBusy('delete');
    try {
      await api.requestDeletion();
      setNotice({ tone: 'success', text: t('profile.delete_done') });
      track('deletion_requested');
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const logout = async () => {
    if (!(await confirm(t('profile.logout_confirm'), t('profile.logout'), t('common.cancel')))) return;
    await useApp.getState().logout();
    router.replace('/login');
  };

  const openUrl = (url?: string) => url && void WebBrowser.openBrowserAsync(url);
  const langMeta = LANGUAGES.find((l) => l.code === lang);

  return (
    <Screen>
      <Txt v="h1" style={{ paddingTop: 12 }}>
        {t('profile.title')}
      </Txt>

      {/* Identity */}
      <Card style={{ marginTop: 16, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View style={styles.avatar}>
          {customer?.name ? (
            <Txt v="h1" color="#fff">
              {customer.name.trim()[0]?.toUpperCase()}
            </Txt>
          ) : (
            <Icon name="account" size={34} color="#fff" />
          )}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Pressable onPress={() => !guest && setNameOpen(true)} disabled={guest} accessibilityRole="button">
            <Row gap={6}>
              <Txt v="h2" numberOfLines={1} style={{ flexShrink: 1 }}>
                {guest ? t('profile.guest') : customer?.name || t('profile.add_name')}
              </Txt>
              {!guest ? <Icon name="pencil-outline" size={18} color={colors.saffronDark} /> : null}
            </Row>
          </Pressable>
          {guest ? <Txt v="caption">{t('profile.guest_sub')}</Txt> : null}
          {customer?.phone ? (
            <Row gap={6}>
              <Txt v="small">{maskPhone(customer.phone)}</Txt>
              {customer.phone_verified ? <Badge label={t('profile.verified')} status="approved" /> : null}
            </Row>
          ) : null}
          {customer?.email ? (
            <Txt v="small" numberOfLines={1}>
              {customer.email}
            </Txt>
          ) : null}
        </View>
      </Card>

      {guest ? (
        <Card style={styles.save} onPress={() => router.push({ pathname: '/login', params: { mode: 'link' } })}>
          <Row gap={12}>
            <Icon name="cellphone-check" size={28} color={colors.saffronDark} />
            <View style={{ flex: 1 }}>
              <Txt v="h3">{t('profile.save_progress')}</Txt>
              <Txt v="caption">{t('profile.save_progress_sub')}</Txt>
            </View>
            <Icon name="chevron-right" color={colors.saffronDark} />
          </Row>
        </Card>
      ) : null}

      {notice ? (
        <Banner tone={notice.tone} style={{ marginTop: 14 }}>
          {notice.text}
        </Banner>
      ) : null}

      <SectionTitle>{t('profile.settings')}</SectionTitle>
      <Card style={{ paddingVertical: 4 }}>
        <ListItem
          icon="translate"
          title={t('profile.language')}
          sub={langMeta ? (langMeta.native === langMeta.name ? langMeta.name : `${langMeta.native} · ${langMeta.name}`) : undefined}
          onPress={() => router.push({ pathname: '/language', params: { from: 'profile' } })}
        />
        <Divider style={{ marginVertical: 0 }} />
        <ToggleRow icon="microphone-message" label={t('voice.hands_free')} sub={t('profile.hands_free_sub')} value={handsFree} onChange={(v) => void useApp.getState().setHandsFree(v)} />
        {!guest ? (
          <>
            <Divider style={{ marginVertical: 0 }} />
            <ToggleRow icon="bell-ring-outline" label={t('profile.reminders')} value={consent('reminders', true)} onChange={(v) => void setConsent('reminders', v)} />
            {customer?.phone ? (
              <>
                <Divider style={{ marginVertical: 0 }} />
                <ToggleRow icon="whatsapp" label={t('profile.whatsapp')} value={consent('whatsapp', false)} onChange={(v) => void setConsent('whatsapp', v)} />
              </>
            ) : null}
          </>
        ) : null}
      </Card>

      <SectionTitle>{t('profile.more')}</SectionTitle>
      <Card style={{ paddingVertical: 4 }}>
        <ListItem icon="bell-outline" title={t('profile.notifications')} onPress={() => router.push('/notifications')} />
        <Divider style={{ marginVertical: 0 }} />
        <ListItem icon="calculator-variant-outline" title={t('profile.emi')} onPress={() => router.push('/emi')} />
        <Divider style={{ marginVertical: 0 }} />
        <ListItem icon="bank-outline" title={t('profile.lenders')} onPress={() => router.push('/lenders')} />
        <Divider style={{ marginVertical: 0 }} />
        <ListItem icon="lifebuoy" title={t('profile.support')} onPress={() => router.push('/help')} />
      </Card>

      <SectionTitle>{t('profile.privacy')}</SectionTitle>
      <Card style={{ paddingVertical: 4 }}>
        <ListItem
          icon="download-outline"
          title={t('profile.download')}
          onPress={exportData}
          right={busy === 'export' ? <Txt v="caption">{t('common.loading')}</Txt> : undefined}
        />
        <Divider style={{ marginVertical: 0 }} />
        <ListItem icon="shield-lock-outline" title={t('profile.privacy_policy')} onPress={() => openUrl(config?.legal.privacy_url)} right={<Icon name="open-in-new" size={18} color={colors.faint} />} />
        <Divider style={{ marginVertical: 0 }} />
        <ListItem icon="file-document-outline" title={t('profile.terms')} onPress={() => openUrl(config?.legal.terms_url)} right={<Icon name="open-in-new" size={18} color={colors.faint} />} />
        {!guest ? (
          <>
            <Divider style={{ marginVertical: 0 }} />
            <ListItem
              icon="account-remove-outline"
              title={t('profile.delete')}
              danger
              onPress={deleteAccount}
              right={busy === 'delete' ? <Txt v="caption">{t('common.loading')}</Txt> : undefined}
            />
          </>
        ) : null}
      </Card>

      <Button title={t('profile.logout')} icon="logout" variant="danger" style={{ marginTop: 22 }} onPress={logout} />

      <View style={{ alignItems: 'center', marginTop: 24, gap: 6 }}>
        <Emblem size={36} />
        <Txt v="caption" center>
          {t('brand.tagline')}
        </Txt>
        <Txt v="caption">{t('profile.version', { v: Constants.expoConfig?.version ?? '1.0.0' })}</Txt>
      </View>

      <Sheet visible={nameOpen} onClose={() => setNameOpen(false)} title={t('profile.edit_name')}>
        <Input value={name} onChangeText={setName} autoCapitalize="words" autoComplete="name" autoFocus placeholder={t('field.full_name')} />
        <Button title={t('common.save')} onPress={saveName} loading={busy === 'name'} disabled={!name.trim()} style={{ marginTop: 14 }} />
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  avatar: { width: 64, height: 64, borderRadius: 20, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  save: { marginTop: 12, backgroundColor: colors.saffronSoft, borderWidth: 1.5, borderColor: colors.saffron, borderRadius: radius.lg },
});
