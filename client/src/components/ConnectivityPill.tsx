import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';

export function ConnectivityPill() {
  const [online, setOnline] = useState<boolean | null>(null);

  useEffect(() => {
    return NetInfo.addEventListener((state: NetInfoState) => {
      setOnline(Boolean(state.isConnected && (state.isInternetReachable ?? true)));
    });
  }, []);

  if (online !== false) return null;

  return (
    <View pointerEvents="none" style={styles.wrap} accessibilityLiveRegion="polite">
      <View style={styles.pill}>
        <View style={styles.dot} />
        <Text style={styles.label}>Offline · pending attempts stay on this device</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 8, left: 12, right: 12, zIndex: 20, alignItems: 'center' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: '#2C3340',
  },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#FFC857' },
  label: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },
});
