import { Tabs, useRouter } from 'expo-router';
import { BottomTabBar } from 'expo-router/tabs';
import { View } from 'react-native';

import { Icon, type IconName } from '@/components/ui/Icon';
import { SearchDock } from '@/components/alimenti/SearchDock';
import { getViewedDay } from '@/data/viewedDay';
import { toLocalDate } from '@/domain/diary';
import { searchDay } from '@/domain/registrationDay';
import { textStyles } from '@/theme/typography';
import { useTheme } from '@/theme/useTheme';

function tabIcon(name: IconName) {
  function TabIcon({ focused }: { focused: boolean }) {
    return <Icon name={name} color={focused ? 'text' : 'textSecondary'} />;
  }
  return TabIcon;
}

/**
 * Le quattro tab di docs/design.md. Ognuna disegna la sua intestazione (ScreenHeader, titolo
 * grande) al posto di quella nativa; il profilo si apre dall'intestazione di Oggi. La ricerca
 * sta sopra le tab, a un tocco da ogni schermata; accanto c'è lo scanner (RF-10). Da Oggi
 * registrano nel giorno in vista, dalle altre tab oggi.
 */
export default function TabsLayout() {
  const { colors } = useTheme();
  const router = useRouter();
  return (
    <Tabs
      tabBar={(props) => {
        // Letto al tocco, non qui: cambiare giorno in Oggi non ridisegna le tab.
        const open = (pathname: '/cerca' | '/scansiona') => {
          const tab = props.state.routes[props.state.index]?.name;
          const date = searchDay(tab, getViewedDay(), toLocalDate(new Date()));
          router.push({ pathname, params: date ? { date } : {} });
        };
        return (
          <View>
            <SearchDock onSearch={() => open('/cerca')} onScan={() => open('/scansiona')} />
            <BottomTabBar {...props} />
          </View>
        );
      }}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.background },
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarLabelStyle: { fontFamily: textStyles.minimum.fontFamily },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Oggi',
          tabBarIcon: tabIcon('today'),
          tabBarButtonTestID: 'tab-oggi',
        }}
      />
      <Tabs.Screen
        name="piano"
        options={{ title: 'Piano', tabBarIcon: tabIcon('plan'), tabBarButtonTestID: 'tab-piano' }}
      />
      <Tabs.Screen
        name="dispensa"
        options={{
          title: 'Dispensa',
          tabBarIcon: tabIcon('pantry'),
          tabBarButtonTestID: 'tab-dispensa',
        }}
      />
      <Tabs.Screen
        name="andamento"
        options={{
          title: 'Andamento',
          tabBarIcon: tabIcon('trend'),
          tabBarButtonTestID: 'tab-andamento',
        }}
      />
    </Tabs>
  );
}
