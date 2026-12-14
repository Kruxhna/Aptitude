/**
 * LessonSearch.tsx
 * Local search sheet over the learner's cached (or freshly fetched) path nodes.
 * Selecting a result is handled by Home, which scrolls the map to that node.
 */

import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  TextInput,
  ScrollView,
} from 'react-native';
import { PathNode, SkillCategory } from '../../api';
import { HomeButton } from './HomeButton';
import { HOME_COLORS, HOME_SYSTEM_TYPE, type HomeTypography } from './homeTheme';

const SKILL_LABELS: Record<SkillCategory, string> = {
  SPATIAL: 'Spatial aptitude',
  QUANTITATIVE: 'Quantitative aptitude',
  VERBAL: 'Verbal aptitude',
  LOGICAL: 'Logical aptitude',
};

export interface LessonSearchProps {
  visible: boolean;
  nodes: PathNode[];
  onClose: () => void;
  onSelect: (node: PathNode) => void;
  typography?: HomeTypography;
  reducedMotion?: boolean;
}

function matches(node: PathNode, query: string): boolean {
  if (!query) return true;
  const haystack = `${node.topic} ${node.skill} ${SKILL_LABELS[node.skill] || ''} ${node.description || ''}`.toLowerCase();
  return haystack.includes(query.toLowerCase().trim());
}

export function LessonSearch({
  visible,
  nodes,
  onClose,
  onSelect,
  typography = HOME_SYSTEM_TYPE,
  reducedMotion = false,
}: LessonSearchProps) {
  const [query, setQuery] = useState('');
  const results = useMemo(() => nodes.filter((node) => matches(node, query)), [nodes, query]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reducedMotion ? 'none' : 'fade'}
      onRequestClose={onClose}
      accessibilityViewIsModal={true}
    >
      <View style={styles.backdrop} accessibilityViewIsModal>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} />
        <View style={styles.sheet}>
          <View style={styles.headerRow}>
            <Text accessibilityRole="header" style={[styles.title, typography.heading]}>Find a lesson</Text>
            <HomeButton
              onPress={onClose}
              accessibilityLabel="Close lesson search"
              reducedMotion={reducedMotion}
              style={styles.closeButton}
            >
              <Text style={[styles.closeText, typography.label]}>Done</Text>
            </HomeButton>
          </View>

          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search topics or skills"
            placeholderTextColor={HOME_COLORS.inkMuted}
            autoFocus
            returnKeyType="search"
            accessibilityLabel="Search lessons by topic or skill"
            style={[styles.input, typography.body]}
          />

          <ScrollView style={styles.results} keyboardShouldPersistTaps="handled">
            {results.length === 0 ? (
              <Text style={[styles.empty, typography.body]}>
                No lessons match your search.
              </Text>
            ) : (
              results.map((node) => (
                <HomeButton
                  key={node.id}
                  onPress={() => onSelect(node)}
                  accessibilityLabel={`${node.topic}, ${SKILL_LABELS[node.skill] || node.skill}, ${node.state.toLowerCase()}`}
                  reducedMotion={reducedMotion}
                  style={styles.resultRow}
                >
                  <View style={styles.resultText}>
                    <Text style={[styles.resultTopic, typography.label]}>{node.topic}</Text>
                    <Text style={[styles.resultSkill, typography.body]}>
                      {SKILL_LABELS[node.skill] || node.skill}
                      {node.state === 'LOCKED' ? ' · Locked' : ''}
                    </Text>
                  </View>
                  <Text style={styles.chevron}>›</Text>
                </HomeButton>
              ))
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(28,19,8,0.38)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: HOME_COLORS.cream,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    alignSelf: 'center',
    width: '100%',
    maxWidth: 560,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 28,
    maxHeight: '75%',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  title: {
    fontSize: 26,
    flexShrink: 1,
    color: HOME_COLORS.ink,
  },
  closeButton: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 24,
    paddingHorizontal: 12,
    backgroundColor: HOME_COLORS.tealSoft,
  },
  closeText: {
    fontSize: 15,
    color: HOME_COLORS.deepTeal,
  },
  input: {
    fontSize: 16,
    minHeight: 48,
    color: HOME_COLORS.ink,
    backgroundColor: HOME_COLORS.white,
    borderWidth: 2,
    borderColor: HOME_COLORS.creamMuted,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 12,
  },
  results: {
    flexGrow: 0,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 56,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: HOME_COLORS.creamMuted,
  },
  resultText: {
    flex: 1,
    minWidth: 0,
  },
  resultTopic: {
    fontSize: 16,
    color: HOME_COLORS.ink,
  },
  resultSkill: {
    fontSize: 13,
    color: HOME_COLORS.inkMuted,
    marginTop: 2,
  },
  chevron: {
    fontSize: 22,
    color: HOME_COLORS.inkMuted,
    marginLeft: 10,
  },
  empty: {
    fontSize: 15,
    color: HOME_COLORS.inkMuted,
    paddingVertical: 24,
    textAlign: 'center',
  },
});

export default LessonSearch;
