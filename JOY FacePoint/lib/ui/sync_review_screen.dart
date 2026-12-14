import 'package:flutter/material.dart';

import '../core/models/terminal_models.dart';
import '../core/services/registration_service.dart';
import '../core/services/setup_service.dart';
import 'motion.dart';
import 'onboarding_widgets.dart';
import 'theme.dart';

/// Screen 08, route `/sync-settings-review`.
///
/// The server has no activation step: a terminal is authorized when it is
/// provisioned. "Complete" re-asks the server and nothing is saved as proof.
class SyncReviewScreen extends StatefulWidget {
  /// The assigned factory, from cache when offline.
  final Future<FactoryAssignment> Function() factory;

  /// Asks the server. Succeeding is what "connected" means here.
  final Future<SetupData> Function() check;

  /// Notifies when [sync] would answer differently.
  final Listenable changes;
  final SyncState Function() sync;
  final Future<String> Function() syncNow;
  final bool preview;
  final VoidCallback onViewFactory;
  final VoidCallback onViewShifts;
  final VoidCallback onContinue;
  final VoidCallback onExit;

  const SyncReviewScreen({
    super.key,
    required this.factory,
    required this.check,
    required this.changes,
    required this.sync,
    required this.syncNow,
    required this.preview,
    required this.onViewFactory,
    required this.onViewShifts,
    required this.onContinue,
    required this.onExit,
  });

  @override
  State<SyncReviewScreen> createState() => _SyncReviewScreenState();
}

class _SyncReviewScreenState extends State<SyncReviewScreen> {
  FactoryAssignment? _cached;
  SetupData? _data;
  RegistrationError? _error;
  String? _syncMessage;
  String? _notice;
  bool _checking = true;
  bool _syncing = false;
  bool _completing = false;
  bool _done = false;

  @override
  void initState() {
    super.initState();
    widget
        .factory()
        .then((f) {
          if (mounted) setState(() => _cached = f);
        })
        .catchError((_) {});
    _check();
  }

  /// True when the server answered.
  Future<bool> _check() async {
    setState(() {
      _checking = true;
      _notice = null;
    });
    RegistrationError? error;
    SetupData? data;
    try {
      data = await widget.check();
      if (data.factory.confirmed.offline) error = const RegistrationError(RegistrationFailure.offline);
    } on RegistrationError catch (e) {
      error = e;
    } catch (_) {
      error = const RegistrationError(RegistrationFailure.server);
    }
    if (!mounted) return false;
    setState(() {
      _checking = false;
      _error = error;
      if (error == null) _data = data;
    });
    return error == null;
  }

  Future<void> _sync() async {
    if (_syncing) return;
    setState(() {
      _syncing = true;
      _syncMessage = null;
    });
    String message;
    try {
      message = await widget.syncNow();
    } catch (_) {
      message = 'Some data could not be synchronized.';
    }
    if (mounted) {
      setState(() {
        _syncing = false;
        _syncMessage = message;
      });
    }
  }

  Future<void> _complete() async {
    if (_completing) return;
    setState(() => _completing = true);
    final ok = await _check();
    if (!mounted) return;
    setState(() {
      _completing = false;
      if (ok && _data!.factory.location.active != false) {
        _done = true;
      } else {
        _notice = 'Device setup could not be completed.${_error == null ? '' : ' ${_error!.title}. ${_error!.help}'}';
      }
    });
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: widget.changes,
    builder: (context, _) => _done
        ? SetupScaffold(
            title: 'JOY FacePoint Setup Completed!',
            subtitle: 'The server confirmed this device. It is ready for employee enrollment.',
            children: _success(_data!),
          )
        : SetupScaffold(
            title: 'Sync Settings & Review',
            subtitle: 'Review your device configuration and synchronization settings.',
            children: _review(widget.sync()),
          ),
  );

  List<Widget> _success(SetupData data) {
    final registration = data.factory.confirmed.registration;
    final checked = data.factory.confirmed.at.toLocal();
    return [
      if (widget.preview) const SetupNote('Preview sample: nothing was activated.', FacePointColors.warning),
      const Center(
        child: ResultBadge(color: FacePointColors.success, icon: Icons.check, drawCheck: true),
      ),
      const SizedBox(height: 18),
      SetupCard(
        icon: Icons.verified_outlined,
        title: 'Device',
        children: [
          SetupRow('Device', registration.serialNumber),
          SetupRow('Factory', registration.workLocationName),
          const SetupRow('Authorization', 'Confirmed by the server'),
          SetupRow('Pending uploads', '${widget.sync().pending}'),
          SetupRow('Checked at', '${dateText(checked)}, ${clockText(checked)}'),
        ],
      ),
      FilledButton(onPressed: widget.onContinue, child: const Text('Continue to Employee Enrollment')),
    ];
  }

  List<Widget> _review(SyncState sync) {
    final factory = _data?.factory ?? _cached;
    final setup = _data?.setup;
    final registration = factory?.confirmed.registration;
    final connected = !_checking && _error == null && _data != null;
    final ready = connected && factory!.location.active != false;
    return [
      if (widget.preview) const SetupNote('Preview sample: not a real device or server.', FacePointColors.warning),
      if (registration != null)
        Entrance(
          child: SetupCard(
            icon: Icons.phonelink_setup,
            title: 'Device',
            children: [
              SetupRow('Device', registration.serialNumber),
              SetupRow('Organization', registration.organizationName),
              SetupRow('Factory', registration.workLocationName),
              SetupRow('Operating mode', _mode(registration).label),
            ],
          ),
        ),
      Entrance(index: 1, child: _connection(sync)),
      const Entrance(
        index: 2,
        child: SetupCard(
          icon: Icons.sync,
          title: 'Synchronization',
          children: [
            SetupRow('Automatic upload', 'Always on'),
            SetupRow('When', 'On reconnect and every 15 minutes while the app is open'),
            SetupRow('Retry', 'Unsent punches are tried again'),
            SetupRow('Network', 'Wi-Fi or mobile data'),
            SetupHint('Fixed by the app. Nothing uploads while the app is closed.'),
          ],
        ),
      ),
      Entrance(
        index: 3,
        child: SetupCard(
          icon: Icons.cloud_off_outlined,
          title: 'Offline Attendance',
          children: [
            SetupRow('Offline capture', sync.offlineProblem == null ? 'Ready' : 'Not available'),
            if (sync.offlineProblem != null) SetupHint(sync.offlineProblem!),
            const SizedBox(height: 6),
            const SetupHint(
              'Without a connection, punches are saved on this device as Pending upload. They '
              'do not count until the server accepts them.',
            ),
          ],
        ),
      ),
      Entrance(index: 4, child: _overview(sync)),
      if (factory != null)
        Entrance(
          index: 5,
          child: SetupCard(
            icon: Icons.fact_check_outlined,
            title: 'Review Device Configuration',
            children: [
              SetupRow('Factory', factory.confirmed.registration.workLocationName),
              SetupRow('Address', [factory.location.address, factory.location.city].whereType<String>().join(', ')),
              Align(
                alignment: Alignment.centerRight,
                child: TextButton(onPressed: widget.onViewFactory, child: const Text('View factory')),
              ),
              SetupRow('Shifts today', setup?.shifts.map((s) => s.name).join(', ')),
              SetupRow('Timezone', setup?.timezone),
              SetupRow('Active policies', setup?.policies.map((p) => p.name).join(', ')),
              Align(
                alignment: Alignment.centerRight,
                child: TextButton(onPressed: widget.onViewShifts, child: const Text('View shifts and policy')),
              ),
            ],
          ),
        ),
      Entrance(index: 6, child: _readiness(sync, factory, setup, connected)),
      if (!_checking && !ready)
        const SetupNote('Some required setup items need attention before activation.', FacePointColors.error),
      if (_notice != null) SetupNote(_notice!, FacePointColors.error),
      SetupCard(
        icon: Icons.rocket_launch_outlined,
        title: 'Your Device Is Almost Ready',
        children: [
          const SetupHint('The server is asked once more before employee enrollment opens.'),
          const SizedBox(height: 12),
          PressScale(
            child: FilledButton(
              onPressed: ready && !_completing ? _complete : null,
              child: _completing
                  ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5))
                  : const Text('Complete Device Setup'),
            ),
          ),
          TextButton(onPressed: _completing ? null : widget.onExit, child: const Text('Save & Exit')),
        ],
      ),
    ];
  }

  static DeviceMode _mode(Registration r) => r.assigned ? DeviceMode.assignedDevice : DeviceMode.factoryKiosk;

  Widget _connection(SyncState sync) {
    final (icon, color, title, detail) = _checking
        ? (Icons.wifi_find, FacePointColors.blue, 'Checking connection', 'Asking JOY PeopleHR…')
        : !sync.online
        ? (
            Icons.wifi_off,
            FacePointColors.warning,
            'Offline',
            'No network connection. Punches stay queued until it returns.',
          )
        : _error == null
        ? (
            Icons.cloud_done_outlined,
            FacePointColors.success,
            'Connected to the attendance service',
            'The server answered and accepted this device.',
          )
        : _error!.kind == RegistrationFailure.offline
        ? (
            Icons.cloud_off_outlined,
            FacePointColors.warning,
            'Server not reachable',
            'The network is on, but JOY PeopleHR did not answer.',
          )
        : (Icons.error_outline, FacePointColors.error, _error!.title, _error!.help);
    return SetupCard(
      icon: icon,
      title: 'Connection Status',
      children: [
        Semantics(
          liveRegion: true,
          child: Text(
            title,
            style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: color),
          ),
        ),
        const SizedBox(height: 4),
        SetupHint(detail),
        const SizedBox(height: 10),
        OutlinedButton(onPressed: _checking ? null : _check, child: const Text('Check Connection')),
      ],
    );
  }

  Widget _overview(SyncState sync) {
    final at = sync.rosterAt?.toLocal();
    return SetupCard(
      icon: Icons.insights_outlined,
      title: 'Synchronization Overview',
      children: [
        if (sync.pending + sync.synced + sync.review == 0 && sync.rosterAt == null)
          const SetupHint('This device has not completed its first synchronization yet.')
        else ...[
          SetupRow('Last staff list download', at == null ? null : '${dateText(at)}, ${clockText(at)}'),
          SetupRow('Pending upload', '${sync.pending}'),
          SetupRow('Synced', '${sync.synced}'),
          SetupRow('Requires review', '${sync.review}'),
          if (sync.lastFailure != null) SetupRow('Last upload problem', sync.lastFailure),
        ],
        const SizedBox(height: 10),
        if (_syncing) const LinearProgressIndicator(),
        if (_syncMessage != null) Semantics(liveRegion: true, child: SetupHint(_syncMessage!)),
        const SizedBox(height: 6),
        OutlinedButton(onPressed: _syncing ? null : _sync, child: const Text('Sync Now')),
      ],
    );
  }

  Widget _readiness(SyncState sync, FactoryAssignment? factory, AttendanceSetup? setup, bool connected) {
    _Check needs(bool ok) => _checking
        ? _Check.pending
        : ok
        ? _Check.completed
        : _Check.attention;
    final confirmed = connected && factory != null;
    final rows = [
      ('Device registration', confirmed ? _Check.completed : _Check.pending),
      (
        'Organization',
        confirmed && factory.confirmed.registration.organizationName.isNotEmpty ? _Check.completed : _Check.pending,
      ),
      ('Factory assignment', confirmed ? needs(factory.location.active != false) : _Check.pending),
      ('Shift roster', connected ? needs(setup!.shifts.isNotEmpty) : _Check.pending),
      ('Attendance policy', connected ? needs(setup!.policies.isNotEmpty) : _Check.pending),
      ('Synchronization settings', _Check.notApplicable),
      (
        'Server connection',
        _checking
            ? _Check.pending
            : connected
            ? _Check.completed
            : _Check.failed,
      ),
    ];
    return SetupCard(
      icon: Icons.checklist,
      title: 'Setup Readiness',
      children: [
        for (final (label, state) in rows)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: MergeSemantics(
              child: Row(
                children: [
                  Icon(state.icon, size: 18, color: state.color),
                  const SizedBox(width: 8),
                  Expanded(child: Text(label, style: const TextStyle(fontSize: 13))),
                  Flexible(
                    child: Text(
                      state.label,
                      textAlign: TextAlign.right,
                      style: const TextStyle(fontSize: 12.5, color: FacePointColors.textMuted),
                    ),
                  ),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

enum _Check {
  completed('Completed', Icons.check_circle, FacePointColors.success),
  pending('Pending', Icons.radio_button_unchecked, FacePointColors.textMuted),
  failed('Failed', Icons.cancel, FacePointColors.error),
  attention('Requires attention', Icons.warning_amber, FacePointColors.warning),
  notApplicable('Not applicable', Icons.remove_circle_outline, FacePointColors.textMuted);

  final String label;
  final IconData icon;
  final Color color;
  const _Check(this.label, this.icon, this.color);
}
