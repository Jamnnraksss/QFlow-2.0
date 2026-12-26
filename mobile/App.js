import './src/backgroundVoiceAlerts';
import React, {useEffect, useRef, useState} from 'react';
import {
  SafeAreaView, View, Text, TextInput, ScrollView,
  TouchableOpacity, StyleSheet, Alert, StatusBar, Image,
  ActivityIndicator, Modal, AppState
} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import {API_URL} from './src/config';
import {getQFlowPushToken} from './src/pushNotifications';

const STORAGE_KEY = 'qflow.activeTicket.phase3';
const SERVER_KEY = 'qflow.backendAddress.v1';

const LEVELS = [
  {label:'Elementary / Grade School',value:'elementary',windowId:1},
  {label:'Junior High School',value:'junior_high',windowId:1},
  {label:'Senior High School',value:'senior_high',windowId:3},
  {label:'College',value:'college',windowId:2}
];

const REQUESTERS = [
  {label:'Student',value:'student'},
  {label:'Parent / Guardian',value:'guardian'}
];

const PRIORITIES = [
  'Regular','Senior Citizen','PWD','Pregnant','Other Priority Group'
];

const WINDOWS = [
  {id:1,label:'Elementary / Junior High'},
  {id:2,label:'College'},
  {id:3,label:'Senior High'}
];

function normalizeServerAddress(raw) {
  const address = String(raw || '').trim().replace(/\/+$/,'');
  if (!/^https?:\/\/[a-z0-9.-]+(?::\d{1,5})?$/i.test(address))
    throw Error('Use an address like http://10.192.29.30:4000');
  if (/^https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::|$)/i.test(address))
    throw Error('Use your computer IPv4 address, not localhost.');
  return address;
}

async function api(baseUrl,path,options={}) {
  const response = await fetch(baseUrl + path,{
    ...options,
    headers:{
      'Content-Type':'application/json',
      ...(options.headers || {})
    }
  });
  const data = await response.json().catch(()=>({}));
  if (!response.ok) {
    const error = new Error(data.error || 'Request failed');
    error.status = response.status;
    throw error;
  }
  return data;
}

function Choice({label,items,value,onChange}) {
  return (
    <View style={styles.choiceGroup}>
      {!!label && <Text style={styles.fieldLabel}>{label}</Text>}
      <View style={styles.choiceList}>
        {items.map(item => {
          const selected = value === item.value;
          return (
            <TouchableOpacity
              key={String(item.value)}
              accessibilityRole="button"
              accessibilityState={{selected}}
              onPress={() => onChange(item.value)}
              style={[styles.choice,selected && styles.choiceSelected]}
            >
              <View style={[styles.radio,selected && styles.radioSelected]}>
                {selected && <View style={styles.radioDot}/>}
              </View>
              <Text style={[styles.choiceText,selected && styles.choiceTextSelected]}>
                {item.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

function SectionTitle({eyebrow,title,description}) {
  return (
    <View style={styles.sectionHeading}>
      {!!eyebrow && <Text style={styles.eyebrow}>{eyebrow}</Text>}
      <Text style={styles.heading}>{title}</Text>
      {!!description && <Text style={styles.description}>{description}</Text>}
    </View>
  );
}

function PrimaryButton({title,onPress,disabled,loading}) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      disabled={disabled || loading}
      onPress={onPress}
      style={[styles.primaryButton,(disabled || loading) && styles.disabled]}
    >
      {loading
        ? <ActivityIndicator color="#fff"/>
        : <Text style={styles.primaryButtonText}>{title}</Text>}
    </TouchableOpacity>
  );
}

function InfoCard({label,value,accent}) {
  return (
    <View style={styles.infoCard}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={[styles.infoValue,accent && {color:accent}]}>{value}</Text>
    </View>
  );
}

export default function App() {
  const [screen,setScreen] = useState('home');

  const [requesterType,setRequesterType] = useState('student');
  const [educationLevel,setEducationLevel] = useState('senior_high');
  const [services,setServices] = useState([]);
  const [serviceId,setServiceId] = useState(null);
  const [priority,setPriority] = useState('Regular');
  const [reason,setReason] = useState('');

  const [ticket,setTicket] = useState(null);
  const [status,setStatus] = useState(null);
  const [submitting,setSubmitting] = useState(false);
  const [loadingServices,setLoadingServices] = useState(false);
  const [servicesError,setServicesError] = useState('');
  const [servicesRefresh,setServicesRefresh] = useState(0);

  const [error,setError] = useState('');
  const lastStatus = useRef(null);
  const [missingTicket,setMissingTicket] = useState(false);

  const [apiBase,setApiBase] = useState(API_URL);
  const [serverInput,setServerInput] = useState(API_URL);
  const [serverReady,setServerReady] = useState(false);
  const [settingsBusy,setSettingsBusy] = useState(false);
  const [settingsMessage,setSettingsMessage] = useState('');
  const [settingsError,setSettingsError] = useState('');

  const [notificationMessage,setNotificationMessage] = useState('');
  const pushRegistrationKey = useRef('');

  const [selectedWindow,setSelectedWindow] = useState(1);
  const [board,setBoard] = useState(null);
  const [boardLoading,setBoardLoading] = useState(false);
  const [boardError,setBoardError] = useState('');
  const [lastBoardUpdate,setLastBoardUpdate] = useState(null);
  const [boardRefresh,setBoardRefresh] = useState(0);

  const [showTurnAlert,setShowTurnAlert] = useState(false);
  const [calledWindow,setCalledWindow] = useState('');

  const assignedWindow =
    LEVELS.find(level => level.value === educationLevel)?.windowId || null;

  const serviceRequired =
    educationLevel === 'college' || educationLevel === 'senior_high';

  const state = status?.status;
  const ended = ['completed','cancelled','no_show'].includes(state);

  const displayWindow =
    status?.counterLabel ||
    `Window ${status?.windowId || assignedWindow || '—'}`;

  // Restore saved server address.
  useEffect(() => {
    let active = true;

    SecureStore.getItemAsync(SERVER_KEY)
      .then(saved => {
        if (!active || !saved) return;
        const url = normalizeServerAddress(saved);
        setApiBase(url);
        setServerInput(url);
      })
      .catch(()=>{})
      .finally(() => {
        if (active) setServerReady(true);
      });

    return () => {active = false;};
  },[]);

  // Restore saved ticket.
  useEffect(() => {
    let active = true;

    SecureStore.getItemAsync(STORAGE_KEY)
      .then(raw => {
        if (!active || !raw) return;
        const previous = JSON.parse(raw);
        if (previous?.ticketNumber && previous?.cancelToken) {
          setTicket(previous);
          lastStatus.current = null;
        }
      })
      .catch(()=>{});

    return () => {active = false;};
  },[]);

  // Load services for College and SHS only.
  useEffect(() => {
    if (!serverReady) return;

    let active = true;
    setServiceId(null);
    setServices([]);
    setServicesError('');

    if (!serviceRequired) {
      setLoadingServices(false);
      return () => {active = false;};
    }

    setLoadingServices(true);

    api(
      apiBase,
      '/api/services?level=' + encodeURIComponent(educationLevel)
    )
      .then(list => {
        if (!active) return;
        if (!Array.isArray(list))
          throw Error('Unexpected response from the server');

        setServices(list);
        if (list.length) setServiceId(list[0].id);
      })
      .catch(e => {
        if (active) setServicesError(e.message);
      })
      .finally(() => {
        if (active) setLoadingServices(false);
      });

    return () => {active = false;};
  },[educationLevel,apiBase,serverReady,servicesRefresh,serviceRequired]);

  // Monitor the active ticket.
  useEffect(() => {
    if (!serverReady || !ticket?.ticketNumber) return;

    let active = true;
    setMissingTicket(false);

    const load = () => api(
      apiBase,
      '/api/tickets/' + encodeURIComponent(ticket.ticketNumber)
    )
      .then(data => {
        if (!active) return;

        if (data.status === 'serving' && lastStatus.current !== 'serving') {
          setCalledWindow(
            data.counterLabel || `Window ${data.windowId}`
          );
          setShowTurnAlert(true);
        }

        lastStatus.current = data.status;
        setStatus(data);
        setMissingTicket(false);
        setError('');
      })
      .catch(e => {
        if (!active) return;

        if (e.status === 404) {
          setMissingTicket(true);
          setStatus(null);
          setError('');
        } else {
          setError(e.message);
        }
      });

    load();
    const timer = setInterval(load,4000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  },[ticket?.ticketNumber,apiBase,serverReady]);

  // Automatically request permission and register this ticket's device token.
  // The same registration is retried when the app returns to the foreground.
  useEffect(() => {
    if (!serverReady || !ticket?.ticketNumber || !ticket?.cancelToken) return;

    let active = true;
    let registering = false;

    const register = async () => {
      if (registering || !active) return;
      registering = true;
      try {
        const pushToken = await getQFlowPushToken();
        if (!active) return;

        const registrationKey = `${ticket.ticketNumber}:${pushToken}`;
        if (pushRegistrationKey.current === registrationKey) return;

        await api(
          apiBase,
          '/api/tickets/' + encodeURIComponent(ticket.ticketNumber) + '/push-token',
          {
            method: 'POST',
            body: JSON.stringify({ cancelToken: ticket.cancelToken, pushToken })
          }
        );

        if (!active) return;
        pushRegistrationKey.current = registrationKey;
        const updated = { ...ticket, pushEnabled: true };
        setTicket(updated);
        await SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(updated)).catch(() => {});
        setNotificationMessage('Voice and phone alerts are enabled for this ticket.');
      } catch (e) {
        console.error('QFLOW PUSH REGISTRATION ERROR:', e);
        if (!active) return;
        // Permission denial or a temporary connection issue must not block queue use.
        setNotificationMessage(
          e.message.includes('permission')
            ? 'Allow notifications in Android settings to receive phone alerts.'
            : 'Could not register phone alerts yet. QFlow will try again when reopened.'
        );
      } finally {
        registering = false;
      }
    };

    register();

    const subscription = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') register();
    });

    return () => {
      active = false;
      subscription.remove();
    };
  }, [ticket?.ticketNumber, ticket?.cancelToken, apiBase, serverReady]);

  // Load public queue board.
  useEffect(() => {
    if (!serverReady || screen !== 'board') return;

    let active = true;

    const loadBoard = async () => {
      try {
        setBoardLoading(true);
        const data = await api(apiBase,'/api/board');

        if (!active) return;
        setBoard(data);
        setBoardError('');
        setLastBoardUpdate(new Date());
      } catch (e) {
        if (active) setBoardError(e.message);
      } finally {
        if (active) setBoardLoading(false);
      }
    };

    loadBoard();
    const timer = setInterval(loadBoard,4000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  },[apiBase,serverReady,screen,selectedWindow,boardRefresh]);

  async function testServerAddress() {
    if (settingsBusy) return;
    setSettingsBusy(true);
    setSettingsError('');
    setSettingsMessage('');

    let timeout;

    try {
      const url = normalizeServerAddress(serverInput);
      const controller = new AbortController();
      timeout = setTimeout(() => controller.abort(),8000);

      const response = await fetch(url + '/api/health',{
        signal:controller.signal
      });

      if (!response.ok)
        throw Error('The server returned HTTP ' + response.status);

      const result = await response.json();
      if (result.ok !== true)
        throw Error('Not a QFlow API response.');

      setSettingsMessage('Connected to QFlow and MySQL.');
    } catch (e) {
      setSettingsError(
        'Connection failed: ' +
        (e.name === 'AbortError' ? 'timed out' : e.message)
      );
    } finally {
      clearTimeout(timeout);
      setSettingsBusy(false);
    }
  }

  async function saveServerAddress() {
    if (settingsBusy) return;
    setSettingsBusy(true);
    setSettingsError('');
    setSettingsMessage('');

    try {
      const url = normalizeServerAddress(serverInput);
      await SecureStore.setItemAsync(SERVER_KEY,url);

      setServerInput(url);
      setApiBase(url);
      setServicesRefresh(n => n + 1);
      setBoardRefresh(n => n + 1);

      setSettingsMessage('Server address saved. Reconnecting...');
    } catch (e) {
      setSettingsError('Cannot save server address: ' + e.message);
    } finally {
      setSettingsBusy(false);
    }
  }

  async function join() {
    if (submitting) return;

    if (serviceRequired && !serviceId) {
      setError('Please select a Registrar service.');
      return;
    }

    if (priority === 'Other Priority Group' && !reason.trim()) {
      setError('Please provide a short reason for the priority request.');
      return;
    }

    setSubmitting(true);
    setError('');

    try {
      const data = await api(apiBase,'/api/tickets',{
        method:'POST',
        body:JSON.stringify({
          requesterType,
          educationLevel,
          serviceId:serviceRequired ? serviceId : null,
          priorityType:priority,
          priorityReason:reason
        })
      });

      const current = {
        ticketNumber:data.ticketNumber,
        cancelToken:data.cancelToken
      };

      setTicket(current);
      setStatus(null);
      setMissingTicket(false);
      lastStatus.current = 'waiting';
      setScreen('ticket');

      try {
        await SecureStore.setItemAsync(
          STORAGE_KEY,
          JSON.stringify(current)
        );
      } catch {
        setError('Ticket created, but could not be saved on this device.');
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setSubmitting(false);
    }
  }


  async function cancelTicket() {
    if (!ticket?.ticketNumber || !ticket?.cancelToken || submitting)
      return;

    setSubmitting(true);
    setError('');

    try {
      await api(
        apiBase,
        '/api/tickets/' + encodeURIComponent(ticket.ticketNumber) + '/cancel',
        {
          method:'POST',
          body:JSON.stringify({cancelToken:ticket.cancelToken})
        }
      );

      setStatus(old => ({...old,status:'cancelled'}));
      lastStatus.current = 'cancelled';
    } catch (e) {
      setError(e.message);
    } finally {
      setSubmitting(false);
    }
  }

  function askCancel() {
    Alert.alert(
      'Cancel your queue?',
      `Ticket ${ticket.ticketNumber} will be removed from the waiting line.`,
      [
        {text:'Keep ticket',style:'cancel'},
        {text:'Yes, cancel',style:'destructive',onPress:cancelTicket}
      ]
    );
  }

  async function newRequest() {
    await SecureStore.deleteItemAsync(STORAGE_KEY).catch(()=>{});
    setTicket(null);
    setStatus(null);
    setMissingTicket(false);
    lastStatus.current = null;
    setError('');
    setReason('');
    setPriority('Regular');
    setShowTurnAlert(false);
    setScreen('home');
  }

  function askClearMissingTicket() {
    Alert.alert(
      'Remove saved ticket?',
      'This ticket was not found on the currently connected server. Check your server settings before removing it.',
      [
        {text:'Keep ticket',style:'cancel'},
        {text:'Remove saved ticket',style:'destructive',onPress:newRequest}
      ]
    );
  }

  function navigate(target) {
    setError('');
    setScreen(target);
  }

  const servingForWindow =
    board?.serving?.filter(item => Number(item.counter_id) === selectedWindow) || [];

  const waitingForWindow =
    board?.waiting?.filter(item => Number(item.window_id) === selectedWindow) || [];

  const selectedWindowInfo =
    WINDOWS.find(item => item.id === selectedWindow);

  function renderHome() {
    return (
      <>
        <View style={styles.welcomeCard}>
          <Text style={styles.welcomeEyebrow}>WELCOME TO</Text>
          <Text style={styles.welcomeTitle}>QFlow</Text>
          <Text style={styles.welcomeDescription}>
            Get your queue number and track your place in line.
          </Text>

          <View style={styles.welcomeActions}>
            <TouchableOpacity
              style={styles.welcomeButton}
              onPress={() => navigate(ticket ? 'ticket' : 'join')}
            >
              <Text style={styles.welcomeButtonText}>
                {ticket ? 'View My Ticket' : 'Join a Queue'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.welcomeOutlineButton}
              onPress={() => navigate('board')}
            >
              <Text style={styles.welcomeOutlineText}>Queue Display</Text>
            </TouchableOpacity>
          </View>
        </View>

        <SectionTitle
          eyebrow="QUICK ACCESS"
          title="What would you like to do?"
        />

        <View style={styles.menuGrid}>
          <TouchableOpacity style={styles.menuCard} onPress={() => navigate('join')}>
            <Text style={styles.menuIcon}>＋</Text>
            <Text style={styles.menuTitle}>Join Queue</Text>
            <Text style={styles.menuDescription}>Select a service and join.</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.menuCard} onPress={() => navigate('board')}>
            <Text style={styles.menuIcon}>▤</Text>
            <Text style={styles.menuTitle}>Queue Display</Text>
            <Text style={styles.menuDescription}>See live queue updates.</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuCard}
            onPress={() => navigate(ticket ? 'ticket' : 'join')}
          >
            <Text style={styles.menuIcon}>▣</Text>
            <Text style={styles.menuTitle}>My Ticket</Text>
            <Text style={styles.menuDescription}>
              {ticket ? ticket.ticketNumber : 'View your active ticket.'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuCard}
            onPress={() => navigate('settings')}
          >
            <Text style={styles.menuIcon}>⚙</Text>
            <Text style={styles.menuTitle}>Settings</Text>
            <Text style={styles.menuDescription}>Server connection.</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.noticeCard}>
          <Text style={styles.noticeTitle}>Reminder</Text>
          <Text style={styles.noticeText}>
            Monitor your ticket and proceed to your assigned window when called.
          </Text>
        </View>
      </>
    );
  }

  function renderJoin() {
    return (
      <>
        <SectionTitle
          eyebrow="QUEUE REGISTRATION"
          title="Join a queue"
          description="Enter your details to get a queue number."
        />

        <View style={styles.card}>
          <Choice
            label="01  WHO IS VISITING?"
            items={REQUESTERS}
            value={requesterType}
            onChange={setRequesterType}
          />

          <View style={styles.separator}/>

          <Choice
            label="02  EDUCATIONAL LEVEL"
            items={LEVELS}
            value={educationLevel}
            onChange={setEducationLevel}
          />

          <View style={styles.windowAssignment}>
            <Text style={styles.windowAssignmentLabel}>ASSIGNED WINDOW</Text>
            <Text style={styles.windowAssignmentValue}>Window {assignedWindow}</Text>
            <Text style={styles.windowAssignmentHint}>
              {assignedWindow === 1
                ? 'Elementary and Junior High'
                : assignedWindow === 2
                ? 'College'
                : 'Senior High School'}
            </Text>
          </View>

          {serviceRequired ? (
            <>
              <View style={styles.separator}/>
              <Text style={styles.fieldLabel}>03  SELECT REGISTRAR SERVICE</Text>

              {!serverReady || loadingServices ? (
                <View style={styles.loadingRow}>
                  <ActivityIndicator color="#087f78"/>
                  <Text style={styles.muted}>Loading services...</Text>
                </View>
              ) : servicesError ? (
                <View style={styles.inlineError}>
                  <Text style={styles.errorText}>{servicesError}</Text>
                  <TouchableOpacity
                    style={styles.outlineButton}
                    onPress={() => setServicesRefresh(n => n + 1)}
                  >
                    <Text style={styles.outlineButtonText}>Retry</Text>
                  </TouchableOpacity>
                </View>
              ) : services.length ? (
                <>
                  <Choice
                    items={services.map(item => ({
                      label:item.name,
                      value:item.id
                    }))}
                    value={serviceId}
                    onChange={setServiceId}
                  />
                  <TouchableOpacity
                    style={styles.textButton}
                    onPress={() => setServicesRefresh(n => n + 1)}
                  >
                    <Text style={styles.textButtonText}>↻ Refresh services</Text>
                  </TouchableOpacity>
                </>
              ) : (
                <View style={styles.inlineError}>
                  <Text style={styles.muted}>No active services found.</Text>
                  <TouchableOpacity
                    style={styles.outlineButton}
                    onPress={() => setServicesRefresh(n => n + 1)}
                  >
                    <Text style={styles.outlineButtonText}>Refresh</Text>
                  </TouchableOpacity>
                </View>
              )}
            </>
          ) : (
            <View style={styles.windowAssignment}>
              <Text style={styles.windowAssignmentValue}>General Queue</Text>
              <Text style={styles.windowAssignmentHint}>
                No service selection required.
              </Text>
            </View>
          )}

          <View style={styles.separator}/>

          <Choice
            label="04  PRIORITY CATEGORY"
            items={PRIORITIES.map(item => ({label:item,value:item}))}
            value={priority}
            onChange={setPriority}
          />

          {priority === 'Other Priority Group' && (
            <View style={styles.inputGroup}>
              <Text style={styles.fieldLabel}>PRIORITY REASON</Text>
              <TextInput
                style={styles.input}
                placeholder="Enter a short reason"
                value={reason}
                onChangeText={setReason}
                maxLength={160}
              />
            </View>
          )}

          <PrimaryButton
            title="Get Queue Number  →"
            onPress={join}
            loading={submitting}
            disabled={
              !serverReady ||
              (serviceRequired && (!serviceId || loadingServices))
            }
          />

          <Text style={styles.helperText}>
            Priority requests may be verified by Registrar staff.
          </Text>
        </View>
      </>
    );
  }

  
function renderBoard() {
  // Find your own ticket in the selected window.
  const myWaitingIndex = waitingForWindow.findIndex(
    item => item.ticket_number === ticket?.ticketNumber
  );

  const myServingTicket = servingForWindow.find(
    item => item.ticket_number === ticket?.ticketNumber
  );

  const hasMyTicketWaiting = myWaitingIndex !== -1;

  return (
    <>
      <SectionTitle
        eyebrow="PUBLIC QUEUE MONITOR"
        title="Queue Display"
        description="View all tickets in your selected window."
      />

      <View style={styles.card}>
        <Text style={styles.fieldLabel}>SELECT WINDOW</Text>

        <View style={styles.windowTabs}>
          {WINDOWS.map(item => (
            <TouchableOpacity
              key={item.id}
              onPress={() => setSelectedWindow(item.id)}
              style={[
                styles.windowTab,
                selectedWindow === item.id && styles.windowTabActive
              ]}
            >
              <Text style={[
                styles.windowTabNumber,
                selectedWindow === item.id && styles.windowTabNumberActive
              ]}>
                {item.id}
              </Text>
              <Text style={[
                styles.windowTabText,
                selectedWindow === item.id && styles.windowTabTextActive
              ]}>
                Window
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.selectedWindowBanner}>
          <Text style={styles.selectedWindowTitle}>
            Window {selectedWindow}
          </Text>
          <Text style={styles.selectedWindowSubtitle}>
            {selectedWindowInfo?.label}
          </Text>
        </View>

        {/* Your private queue position */}
        {ticket && !ended && (
          <View style={styles.myQueueCard}>
            <Text style={styles.myQueueLabel}>YOUR QUEUE STATUS</Text>

            <Text style={styles.myQueueNumber}>
              {ticket.ticketNumber}
            </Text>

            {myServingTicket ? (
              <Text style={styles.myQueueMessage}>
                It's your turn! Please proceed to this window.
              </Text>
            ) : hasMyTicketWaiting ? (
              <>
                <Text style={styles.myQueueMessage}>
                  {myWaitingIndex === 0
                    ? 'You are next in line!'
                    : `${myWaitingIndex} ${
                        myWaitingIndex === 1 ? 'person' : 'people'
                      } ahead of you`}
                </Text>
              </>
            ) : (
              <Text style={styles.myQueueMessage}>
                {Number(status?.windowId) === selectedWindow
                  ? 'Your ticket is not currently in the waiting list.'
                  : `Your ticket is assigned to Window ${status?.windowId || assignedWindow}.`}
              </Text>
            )}
          </View>
        )}

        <View style={styles.boardStats}>
          <InfoCard
            label="WAITING"
            value={waitingForWindow.length}
          />
          <InfoCard
            label="NOW SERVING"
            value={servingForWindow.length}
            accent="#087f78"
          />
        </View>

        {/* Now Serving */}
        <View style={styles.boardSection}>
          <Text style={styles.boardSectionTitle}>NOW SERVING</Text>

          {servingForWindow.length ? (
            servingForWindow.map(item => {
              const isMine =
                item.ticket_number === ticket?.ticketNumber;

              return (
                <View
                  key={item.ticket_number}
                  style={[
                    styles.servingCard,
                    isMine && styles.myTicketHighlight
                  ]}
                >
                  <View>
                    {isMine && (
                      <Text style={styles.myTicketBadge}>
                        YOUR TICKET
                      </Text>
                    )}

                    <Text style={styles.servingLabel}>
                      PLEASE PROCEED
                    </Text>

                    <Text style={styles.servingTicket}>
                      {item.ticket_number}
                    </Text>

                    <Text style={styles.servingService}>
                      {item.service_name || 'General Queue'}
                    </Text>
                  </View>

                  <View style={styles.servingBadge}>
                    <Text style={styles.servingBadgeText}>
                      SERVING
                    </Text>
                  </View>
                </View>
              );
            })
          ) : (
            <View style={styles.emptyState}>
              <Text style={styles.emptyStateTitle}>
                No ticket being served
              </Text>
              <Text style={styles.emptyStateText}>
                This window is currently idle.
              </Text>
            </View>
          )}
        </View>

        {/* All Waiting Tickets */}
        <View style={styles.boardSection}>
          <Text style={styles.boardSectionTitle}>
            WAITING LINE ({waitingForWindow.length})
          </Text>

          {waitingForWindow.length ? (
            waitingForWindow.map((item,index) => {
              const isMine =
                item.ticket_number === ticket?.ticketNumber;

              return (
                <View
                  key={item.ticket_number}
                  style={[
                    styles.waitingRow,
                    isMine && styles.myWaitingRow
                  ]}
                >
                  <View style={[
                    styles.waitingNumberBox,
                    isMine && styles.myWaitingNumberBox
                  ]}>
                    <Text style={[
                      styles.waitingNumber,
                      isMine && styles.myWaitingNumber
                    ]}>
                      {item.ticket_number}
                    </Text>
                  </View>

                  <View style={styles.waitingDetails}>
                    {isMine && (
                      <Text style={styles.myTicketBadge}>
                        YOUR TICKET
                      </Text>
                    )}

                    <Text style={styles.waitingService}>
                      {item.service_name || 'General Queue'}
                    </Text>

                    <Text style={styles.waitingPriority}>
                      {item.priority_type}
                    </Text>

                    {isMine && (
                      <Text style={styles.myQueuePosition}>
                        {index === 0
                          ? 'You are next!'
                          : `${index} ${
                              index === 1 ? 'person' : 'people'
                            } ahead of you`}
                      </Text>
                    )}
                  </View>

                  <View style={styles.waitingEstimate}>
                    <Text style={[
                      styles.waitingEstimateValue,
                      isMine && {color:'#087f78'}
                    ]}>
                      {item.estimatedWaitMinutes == null
                        ? '—'
                        : item.estimatedWaitMinutes === 0
                        ? 'Next'
                        : `${item.estimatedWaitMinutes}m`}
                    </Text>

                    <Text style={styles.waitingEstimateLabel}>
                      EST.
                    </Text>
                  </View>
                </View>
              );
            })
          ) : (
            <View style={styles.emptyState}>
              <Text style={styles.emptyStateTitle}>
                No waiting tickets
              </Text>
              <Text style={styles.emptyStateText}>
                The waiting line is empty.
              </Text>
            </View>
          )}
        </View>

        {!!boardError && (
          <Text style={styles.errorText}>
            Could not update queue: {boardError}
          </Text>
        )}

        <TouchableOpacity
          style={styles.outlineButton}
          onPress={() => setBoardRefresh(n => n + 1)}
        >
          <Text style={styles.outlineButtonText}>
            ↻ Refresh Queue
          </Text>
        </TouchableOpacity>

        <Text style={styles.helperText}>
          {lastBoardUpdate
            ? `Last updated: ${lastBoardUpdate.toLocaleTimeString()}`
            : boardLoading
            ? 'Loading queue...'
            : 'Waiting for queue information...'}
        </Text>
      </View>
    </>
  );
}

  function renderTicket() {
    return (
      <>
        <SectionTitle
          eyebrow="YOUR QUEUE"
          title={
            missingTicket ? 'Saved ticket unavailable'
            : state === 'serving' ? "It's your turn!"
            : state === 'completed' ? 'Service completed'
            : state === 'cancelled' ? 'Queue cancelled'
            : state === 'no_show' ? 'Marked No-show'
            : 'My Ticket'
          }
        />

        <View style={styles.card}>
          <Text style={styles.ticketLabel}>QUEUE NUMBER</Text>
          <Text style={styles.ticketNumber}>{ticket?.ticketNumber}</Text>

          <View style={styles.statusPill}>
            <View style={[
              styles.statusDot,
              state === 'serving' && styles.statusDotServing,
              ended && styles.statusDotEnded
            ]}/>
            <Text style={styles.statusText}>
              {missingTicket
                ? 'NOT FOUND'
                : state === 'no_show'
                ? 'NO-SHOW'
                : (state || 'CHECKING').toUpperCase()}
            </Text>
          </View>

          {!!status?.serviceName && (
            <Text style={styles.ticketService}>{status.serviceName}</Text>
          )}

          <View style={styles.windowAssignment}>
            <Text style={styles.windowAssignmentLabel}>REGISTRAR WINDOW</Text>
            <Text style={styles.windowAssignmentValue}>{displayWindow}</Text>
          </View>

          {missingTicket && (
            <View style={styles.inlineError}>
              <Text style={styles.errorText}>This ticket was not found on the connected server.</Text>
              <Text style={styles.helperText}>Check your server settings before clearing it.</Text>
              <TouchableOpacity
                style={styles.dangerOutlineButton}
                onPress={askClearMissingTicket}
              >
                <Text style={styles.dangerButtonText}>Clear unavailable ticket</Text>
              </TouchableOpacity>
            </View>
          )}

          {state === 'waiting' && !missingTicket && (
            <>
              <View style={styles.estimateCard}>
                <Text style={styles.estimateLabel}>ESTIMATED WAIT</Text>
                <Text style={styles.estimateValue}>
                  {status?.estimatedWaitMinutes == null
                    ? 'Not available'
                    : status.estimatedWaitMinutes === 0
                    ? 'Next in line'
                    : `~${status.estimatedWaitMinutes} minutes`}
                </Text>
                <Text style={styles.estimateHint}>
                  {status?.peopleAhead == null
                    ? ''
                    : `${status.peopleAhead} ticket(s) ahead`}
                </Text>
              </View>

              <Text style={styles.helperText}>
                You can leave QFlow in the background. QFlow will announce your turn when you are called.
              </Text>

              <Text style={ticket?.pushEnabled ? styles.successText : styles.helperText}>
                {ticket?.pushEnabled
                  ? 'Voice and phone alerts are enabled for this ticket.'
                  : (notificationMessage || 'Setting up phone alerts...')}
              </Text>

              <TouchableOpacity
                disabled={submitting}
                style={[styles.dangerOutlineButton,submitting && styles.disabled]}
                onPress={askCancel}
              >
                <Text style={styles.dangerButtonText}>
                  {submitting ? 'Cancelling...' : 'Cancel My Queue'}
                </Text>
              </TouchableOpacity>
            </>
          )}

          {state === 'serving' && !missingTicket && (
            <View style={styles.servingNotice}>
              <Text style={styles.servingNoticeTitle}>It's your turn!</Text>
              <Text style={styles.servingNoticeText}>
                Please proceed to {displayWindow}.
              </Text>
            </View>
          )}

          {state === 'completed' && (
            <View style={styles.successNotice}>
              <Text style={styles.successNoticeTitle}>Thank you!</Text>
              <Text style={styles.successNoticeText}>Your transaction is complete.</Text>
            </View>
          )}

          {state === 'cancelled' && (
            <Text style={styles.helperText}>Your ticket has been removed from the queue.</Text>
          )}

          {state === 'no_show' && (
            <Text style={styles.helperText}>Registrar staff marked this ticket as No-show.</Text>
          )}

          {ended && !missingTicket && (
            <PrimaryButton title="Join Another Queue" onPress={newRequest}/>
          )}
        </View>
      </>
    );
  }

  function renderSettings() {
    return (
      <>
        <SectionTitle
          eyebrow="APPLICATION SETTINGS"
          title="Server Connection"
          description="Connect to the computer running QFlow."
        />

        <View style={styles.card}>
          <Text style={styles.fieldLabel}>QFLOW SERVER ADDRESS</Text>
          <TextInput
            style={styles.input}
            value={serverInput}
            onChangeText={setServerInput}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            placeholder="http://10.192.29.30:4000"
            accessibilityLabel="Backend server address"
          />

          <Text style={styles.helperText}>
            Use your computer's IPv4 address. Both devices must share the same network.
          </Text>

          <Text style={styles.connectionAddress}>Currently using: {apiBase}</Text>

          <TouchableOpacity
            disabled={settingsBusy}
            style={[styles.outlineButton,settingsBusy && styles.disabled]}
            onPress={testServerAddress}
          >
            <Text style={styles.outlineButtonText}>
              {settingsBusy ? 'Checking...' : 'Test Connection'}
            </Text>
          </TouchableOpacity>

          <PrimaryButton
            title="Save Address & Reconnect"
            onPress={saveServerAddress}
            loading={settingsBusy}
          />

          {!!settingsMessage && <Text style={styles.successText}>{settingsMessage}</Text>}
          {!!settingsError && <Text style={styles.errorText}>{settingsError}</Text>}
        </View>
      </>
    );
  }

  return (
    <SafeAreaView style={styles.page}>
      <StatusBar barStyle="light-content" backgroundColor="#10273b"/>

      <View style={styles.header}>
        <View style={styles.headerTop}>
          <Image
            source={require('./assets/qflow-logo-white.png')}
            style={styles.logo}
            resizeMode="contain"
            accessibilityLabel="QFlow logo"
          />
        </View>
        <Text style={styles.headerSubtitle}>REGISTRAR QUEUE MANAGEMENT</Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {screen === 'home' && renderHome()}
        {screen === 'join' && renderJoin()}
        {screen === 'board' && renderBoard()}
        {screen === 'ticket' && (ticket ? renderTicket() : renderHome())}
        {screen === 'settings' && renderSettings()}

        {!!error && (
          <View style={styles.globalError}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}
      </ScrollView>

      {/* Custom full-screen turn notification */}
      <Modal
        visible={showTurnAlert}
        transparent
        animationType="fade"
        onRequestClose={() => setShowTurnAlert(false)}
        statusBarTranslucent
      >
        <View style={styles.turnOverlay}>
          <View style={styles.turnModal}>
            <View style={styles.turnIconCircle}>
              <Text style={styles.turnIcon}>!</Text>
            </View>

            <Text style={styles.turnEyebrow}>QFLOW NOTIFICATION</Text>
            <Text style={styles.turnTitle}>IT'S YOUR TURN!</Text>
            <Text style={styles.turnSubtitle}>Please proceed to</Text>

            <View style={styles.turnWindowBox}>
              <Text style={styles.turnWindowLabel}>YOUR ASSIGNED WINDOW</Text>
              <Text style={styles.turnWindow}>{calledWindow}</Text>
            </View>

            <Text style={styles.turnTicketLabel}>QUEUE NUMBER</Text>
            <Text style={styles.turnTicket}>{ticket?.ticketNumber}</Text>

            <Text style={styles.turnMessage}>Please approach the counter now.</Text>

            <TouchableOpacity
              style={styles.turnButton}
              onPress={() => setShowTurnAlert(false)}
              activeOpacity={0.85}
            >
              <Text style={styles.turnButtonText}>GOT IT</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <View style={styles.bottomNavigation}>
        {[
          {id:'home',icon:'⌂',label:'Home'},
          {id:'join',icon:'＋',label:'Join Queue'},
          {id:'board',icon:'▤',label:'Queue Display'},
          {id:'ticket',icon:'▣',label:'My Ticket'}
        ].map(item => (
          <TouchableOpacity
            key={item.id}
            style={styles.navItem}
            onPress={() => navigate(item.id)}
          >
            <Text style={[styles.navIcon,screen === item.id && styles.navActive]}>
              {item.icon}
            </Text>
            <Text style={[styles.navLabel,screen === item.id && styles.navActive]}>
              {item.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page:{flex:1,backgroundColor:'#f3f6f9'},
  header:{
    backgroundColor:'#10273b',
    paddingHorizontal:20,
    paddingTop:12,
    paddingBottom:15
  },
  headerTop:{
    flexDirection:'row',
    alignItems:'center'
  },
  logo:{width:125,height:54},
  headerSubtitle:{
    color:'#9fb9c8',
    fontSize:10,
    fontWeight:'800',
    letterSpacing:2,
    marginTop:2
  },
  scroll:{flex:1},
  content:{padding:18,paddingBottom:30},

  welcomeCard:{
    backgroundColor:'#102f43',
    borderRadius:22,
    padding:23,
    marginBottom:26
  },
  welcomeEyebrow:{
    color:'#80c9bd',
    fontSize:11,
    fontWeight:'800',
    letterSpacing:2
  },
  welcomeTitle:{
    color:'#fff',
    fontSize:38,
    fontWeight:'900',
    marginTop:7
  },
  welcomeDescription:{
    color:'#d1e0e7',
    fontSize:14,
    lineHeight:22,
    marginTop:8
  },
  welcomeActions:{marginTop:20,gap:10},
  welcomeButton:{
    backgroundColor:'#0a9a8c',
    padding:15,
    borderRadius:12,
    alignItems:'center'
  },
  welcomeButtonText:{color:'#fff',fontWeight:'900',fontSize:14},
  welcomeOutlineButton:{
    borderWidth:1,
    borderColor:'#6f9ba6',
    padding:14,
    borderRadius:12,
    alignItems:'center'
  },
  welcomeOutlineText:{color:'#fff',fontWeight:'800'},

  sectionHeading:{marginBottom:14},
  eyebrow:{
    color:'#087f78',
    fontSize:10,
    fontWeight:'900',
    letterSpacing:2,
    marginBottom:6
  },
  heading:{fontSize:25,fontWeight:'900',color:'#10273b'},
  description:{color:'#687b8c',fontSize:13,lineHeight:20,marginTop:5},

  menuGrid:{
    flexDirection:'row',
    flexWrap:'wrap',
    justifyContent:'space-between'
  },
  menuCard:{
    width:'48%',
    minHeight:145,
    backgroundColor:'#fff',
    borderRadius:17,
    padding:16,
    marginBottom:13,
    borderWidth:1,
    borderColor:'#e8edf1'
  },
  menuIcon:{color:'#087f78',fontSize:27,fontWeight:'800',marginBottom:13},
  menuTitle:{color:'#10273b',fontSize:15,fontWeight:'900'},
  menuDescription:{color:'#718292',fontSize:12,lineHeight:18,marginTop:6},

  noticeCard:{backgroundColor:'#e7f3f2',borderRadius:15,padding:16,marginTop:5},
  noticeTitle:{color:'#075d57',fontWeight:'900',fontSize:14},
  noticeText:{color:'#496c70',fontSize:12,lineHeight:19,marginTop:6},

  card:{
    backgroundColor:'#fff',
    borderRadius:19,
    padding:17,
    borderWidth:1,
    borderColor:'#e8edf1',
    marginBottom:16
  },
  choiceGroup:{marginBottom:7},
  fieldLabel:{
    color:'#526879',
    fontWeight:'900',
    fontSize:11,
    letterSpacing:1,
    marginBottom:10,
    marginTop:7
  },
  choiceList:{gap:7},
  choice:{
    flexDirection:'row',
    alignItems:'center',
    padding:13,
    borderRadius:11,
    backgroundColor:'#f6f8fa',
    borderWidth:1,
    borderColor:'#edf1f4'
  },
  choiceSelected:{backgroundColor:'#e8f5f2',borderColor:'#0a9286'},
  radio:{
    width:19,
    height:19,
    borderRadius:10,
    borderWidth:1.5,
    borderColor:'#9aabb5',
    marginRight:11,
    alignItems:'center',
    justifyContent:'center'
  },
  radioSelected:{borderColor:'#087f78'},
  radioDot:{width:9,height:9,borderRadius:5,backgroundColor:'#087f78'},
  choiceText:{flex:1,color:'#344b5d',fontSize:13,fontWeight:'600'},
  choiceTextSelected:{color:'#075d57',fontWeight:'800'},
  separator:{height:1,backgroundColor:'#edf1f4',marginVertical:17},

  windowAssignment:{
    backgroundColor:'#e8f5f2',
    padding:15,
    borderRadius:13,
    marginTop:12
  },
  windowAssignmentLabel:{color:'#507a78',fontSize:10,fontWeight:'900',letterSpacing:1},
  windowAssignmentValue:{color:'#075d57',fontSize:23,fontWeight:'900',marginTop:5},
  windowAssignmentHint:{color:'#507a78',fontSize:12,marginTop:3,lineHeight:18},

  inputGroup:{marginTop:14},
  input:{
    backgroundColor:'#f5f7f9',
    borderWidth:1,
    borderColor:'#e5ebef',
    padding:14,
    borderRadius:11,
    color:'#10273b',
    fontSize:14
  },
  primaryButton:{
    backgroundColor:'#087f78',
    padding:16,
    borderRadius:12,
    alignItems:'center',
    justifyContent:'center',
    marginTop:17,
    minHeight:51
  },
  primaryButtonText:{color:'#fff',fontSize:14,fontWeight:'900'},
  disabled:{opacity:0.5},
  helperText:{color:'#7b8b98',fontSize:11,lineHeight:18,marginTop:12},
  muted:{color:'#718292',fontSize:13,lineHeight:19},
  loadingRow:{flexDirection:'row',alignItems:'center',gap:10,paddingVertical:12},
  inlineError:{backgroundColor:'#fff5f4',borderRadius:12,padding:13,marginTop:8},
  errorText:{color:'#ad3434',fontSize:13,lineHeight:19,marginTop:5},
  successText:{color:'#08745f',fontSize:12,fontWeight:'700',lineHeight:19,marginTop:10},
  outlineButton:{
    borderWidth:1.3,
    borderColor:'#087f78',
    padding:13,
    borderRadius:11,
    alignItems:'center',
    marginTop:12
  },
  outlineButtonText:{color:'#087f78',fontWeight:'800',fontSize:13},
  textButton:{alignSelf:'flex-start',paddingVertical:10},
  textButtonText:{color:'#087f78',fontSize:12,fontWeight:'800'},

  ticketLabel:{
    color:'#607789',
    fontWeight:'900',
    letterSpacing:2,
    fontSize:11,
    textAlign:'center',
    marginTop:9
  },
  ticketNumber:{
    fontSize:51,
    color:'#10273b',
    fontWeight:'900',
    textAlign:'center',
    marginVertical:8
  },
  statusPill:{
    flexDirection:'row',
    alignItems:'center',
    alignSelf:'center',
    backgroundColor:'#f0f4f6',
    paddingHorizontal:13,
    paddingVertical:8,
    borderRadius:20,
    marginBottom:14
  },
  statusDot:{width:8,height:8,borderRadius:5,backgroundColor:'#d6a34a',marginRight:7},
  statusDotServing:{backgroundColor:'#087f78'},
  statusDotEnded:{backgroundColor:'#8796a0'},
  statusText:{color:'#526879',fontSize:10,fontWeight:'900',letterSpacing:1},
  ticketService:{textAlign:'center',color:'#536b7c',fontSize:13,marginBottom:8},

  estimateCard:{
    backgroundColor:'#e8f5f2',
    borderRadius:15,
    padding:17,
    alignItems:'center',
    marginTop:18
  },
  estimateLabel:{color:'#507a78',fontSize:10,fontWeight:'900',letterSpacing:1},
  estimateValue:{color:'#087f78',fontSize:27,fontWeight:'900',marginTop:8},
  estimateHint:{color:'#507a78',fontSize:12,marginTop:5},

  servingNotice:{
    backgroundColor:'#e8f5f2',
    padding:17,
    borderRadius:14,
    marginTop:17,
    alignItems:'center'
  },
  servingNoticeTitle:{color:'#075d57',fontSize:20,fontWeight:'900'},
  servingNoticeText:{color:'#507a78',marginTop:6,textAlign:'center'},
  successNotice:{backgroundColor:'#e8f5f2',padding:17,borderRadius:14,marginTop:17},
  successNoticeTitle:{color:'#075d57',fontWeight:'900',fontSize:17},
  successNoticeText:{color:'#507a78',marginTop:5,fontSize:13},

  dangerOutlineButton:{
    borderWidth:1.3,
    borderColor:'#bd4b4b',
    padding:14,
    borderRadius:11,
    alignItems:'center',
    marginTop:14
  },
  dangerButtonText:{color:'#b13b3b',fontWeight:'900',fontSize:13},

  windowTabs:{flexDirection:'row',gap:8,marginBottom:15},
  windowTab:{
    flex:1,
    backgroundColor:'#f3f6f8',
    borderRadius:12,
    paddingVertical:12,
    alignItems:'center',
    borderWidth:1,
    borderColor:'#e7edf0'
  },
  windowTabActive:{backgroundColor:'#e4f3f0',borderColor:'#087f78'},
  windowTabNumber:{fontSize:20,fontWeight:'900',color:'#627687'},
  windowTabNumberActive:{color:'#087f78'},
  windowTabText:{fontSize:10,color:'#718292',fontWeight:'800'},
  windowTabTextActive:{color:'#087f78'},

  selectedWindowBanner:{
    backgroundColor:'#102f43',
    borderRadius:14,
    padding:16,
    marginBottom:13
  },
  selectedWindowTitle:{color:'#fff',fontSize:22,fontWeight:'900'},
  selectedWindowSubtitle:{color:'#b9d0d8',fontSize:12,marginTop:4},
  boardStats:{flexDirection:'row',gap:10},
  infoCard:{flex:1,backgroundColor:'#f4f7f9',borderRadius:12,padding:13},
  infoLabel:{color:'#718292',fontSize:9,fontWeight:'900',letterSpacing:1},
  infoValue:{color:'#10273b',fontSize:24,fontWeight:'900',marginTop:5},
  boardSection:{marginTop:22},
  boardSectionTitle:{color:'#526879',fontSize:11,fontWeight:'900',letterSpacing:1,marginBottom:11},

  servingCard:{
    backgroundColor:'#e8f5f2',
    borderWidth:1,
    borderColor:'#cce7e1',
    borderRadius:14,
    padding:15,
    flexDirection:'row',
    alignItems:'center',
    justifyContent:'space-between'
  },
  servingLabel:{color:'#507a78',fontSize:9,fontWeight:'900',letterSpacing:1},
  servingTicket:{color:'#075d57',fontSize:29,fontWeight:'900',marginTop:4},
  servingService:{color:'#507a78',fontSize:11,marginTop:3,maxWidth:190},
  servingBadge:{backgroundColor:'#087f78',paddingHorizontal:10,paddingVertical:7,borderRadius:20},
  servingBadgeText:{color:'#fff',fontSize:9,fontWeight:'900'},

  waitingRow:{
    flexDirection:'row',
    alignItems:'center',
    backgroundColor:'#f6f8fa',
    borderRadius:12,
    padding:11,
    marginBottom:8
  },
  waitingNumberBox:{backgroundColor:'#e6edf2',borderRadius:9,padding:9,minWidth:78,alignItems:'center'},
  waitingNumber:{color:'#102f43',fontWeight:'900',fontSize:13},
  waitingDetails:{flex:1,paddingHorizontal:10},
  waitingService:{color:'#344b5d',fontSize:12,fontWeight:'800'},
  waitingPriority:{color:'#82919d',fontSize:10,marginTop:4},
  waitingEstimate:{alignItems:'center',minWidth:40},
  waitingEstimateValue:{color:'#087f78',fontSize:14,fontWeight:'900'},
  waitingEstimateLabel:{color:'#82919d',fontSize:8,fontWeight:'800',marginTop:2},

  emptyState:{backgroundColor:'#f6f8fa',padding:19,borderRadius:12,alignItems:'center'},
  emptyStateTitle:{color:'#40596b',fontWeight:'900',fontSize:13},
  emptyStateText:{color:'#82919d',fontSize:11,textAlign:'center',lineHeight:17,marginTop:5},

  connectionAddress:{color:'#526879',fontSize:11,marginTop:14},
  globalError:{backgroundColor:'#fff1f0',borderRadius:12,padding:12,marginTop:8,marginBottom:15},

  bottomNavigation:{
    flexDirection:'row',
    backgroundColor:'#fff',
    borderTopWidth:1,
    borderTopColor:'#e7edf0',
    paddingTop:9,
    paddingBottom:8
  },
  navItem:{flex:1,alignItems:'center',justifyContent:'center',paddingVertical:3},
  navIcon:{color:'#8796a0',fontSize:21,fontWeight:'800'},
  navLabel:{color:'#8796a0',fontSize:9,fontWeight:'700',marginTop:3},
  navActive:{color:'#087f78'},

  // Custom turn alert
  turnOverlay:{
    flex:1,
    backgroundColor:'rgba(5,18,29,0.88)',
    justifyContent:'center',
    alignItems:'center',
    padding:22
  },
  turnModal:{
    width:'100%',
    maxWidth:420,
    backgroundColor:'#fff',
    borderRadius:25,
    padding:25,
    alignItems:'center',
    elevation:15
  },
  turnIconCircle:{
    width:68,
    height:68,
    borderRadius:34,
    backgroundColor:'#e5f5f1',
    alignItems:'center',
    justifyContent:'center',
    marginBottom:17
  },
  turnIcon:{color:'#087f78',fontSize:42,fontWeight:'900'},
  turnEyebrow:{color:'#087f78',fontSize:10,fontWeight:'900',letterSpacing:2},
  turnTitle:{
    color:'#10273b',
    fontSize:27,
    fontWeight:'900',
    textAlign:'center',
    marginTop:9
  },
  turnSubtitle:{color:'#718292',fontSize:14,marginTop:15},
  turnWindowBox:{
    width:'100%',
    backgroundColor:'#102f43',
    borderRadius:16,
    padding:19,
    alignItems:'center',
    marginTop:12
  },
  turnWindowLabel:{color:'#a9c5ce',fontSize:10,fontWeight:'800',letterSpacing:1.5},
  turnWindow:{color:'#5de0c1',fontSize:29,fontWeight:'900',marginTop:7},
  turnTicketLabel:{color:'#718292',fontSize:10,fontWeight:'900',letterSpacing:1.5,marginTop:22},
  turnTicket:{color:'#10273b',fontSize:38,fontWeight:'900',marginTop:4},
  turnMessage:{color:'#526879',fontSize:13,textAlign:'center',marginTop:8},
  turnButton:{
    width:'100%',
    backgroundColor:'#087f78',
    padding:17,
    borderRadius:13,
    alignItems:'center',
    marginTop:23
  },
  turnButtonText:{color:'#fff',fontSize:14,fontWeight:'900',letterSpacing:1},

myQueueCard: {
  backgroundColor: '#e3f5ef',
  borderWidth: 1.5,
  borderColor: '#8bcdb9',
  borderRadius: 15,
  padding: 17,
  marginBottom: 15,
  alignItems: 'center'
},
myQueueLabel: {
  color: '#087f78',
  fontSize: 10,
  fontWeight: '900',
  letterSpacing: 1.5
},
myQueueNumber: {
  color: '#102f43',
  fontSize: 30,
  fontWeight: '900',
  marginTop: 7
},
myQueueMessage: {
  color: '#087f78',
  fontSize: 13,
  fontWeight: '800',
  textAlign: 'center',
  marginTop: 7
},
myTicketHighlight: {
  backgroundColor: '#d9f4e9',
  borderWidth: 2,
  borderColor: '#087f78'
},
myWaitingRow: {
  backgroundColor: '#d9f4e9',
  borderWidth: 2,
  borderColor: '#087f78'
},
myWaitingNumberBox: {
  backgroundColor: '#087f78'
},
myWaitingNumber: {
  color: '#ffffff'
},
myTicketBadge: {
  color: '#087f78',
  fontSize: 9,
  fontWeight: '900',
  letterSpacing: 1,
  marginBottom: 4
},
myQueuePosition: {
  color: '#087f78',
  fontSize: 10,
  fontWeight: '900',
  marginTop: 5
},


  
});
