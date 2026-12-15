import 'package:flutter/material.dart';

import 'theme.dart';

import '../core/services/terminal_controller.dart';
import '../enrollment_screen.dart';

/// Terminal tools. The kiosk asks for the admin PIN first; the welcome screen of an unregistered or
/// rejected terminal cannot, since there is no accepted key to check it with.
class ToolsScreen extends StatefulWidget {
  final TerminalController ctrl;
  const ToolsScreen({super.key, required this.ctrl});

  @override
  State<ToolsScreen> createState() => _ToolsScreenState();
}

class _ToolsScreenState extends State<ToolsScreen> {
  int _tab = 0;

  @override
  Widget build(BuildContext context) {
    final ctrl = widget.ctrl;
    return ListenableBuilder(
      listenable: ctrl,
      builder: (context, _) => Scaffold(
        appBar: AppBar(
          title: const Text('Terminal tools'),
          actions: [
            IconButton(
              tooltip: 'Employee enrollment',
              icon: const Icon(Icons.groups_outlined),
              onPressed: () => Navigator.of(context).pushNamed('/enrollment-home'),
            ),
            IconButton(
              tooltip: 'Factory setup',
              icon: const Icon(Icons.factory_outlined),
              onPressed: () => Navigator.of(context).pushNamed('/factory-setup'),
            ),
          ],
        ),
        body: [
          _DeviceHealthScreen(ctrl: ctrl),
          _SyncStatusScreen(ctrl: ctrl),
          _ShiftOtScreen(ctrl: ctrl),
          _AuditLogsScreen(ctrl: ctrl),
        ][_tab],
        bottomNavigationBar: NavigationBar(
          selectedIndex: _tab,
          onDestinationSelected: (i) => setState(() => _tab = i),
          destinations: const [
            NavigationDestination(icon: Icon(Icons.health_and_safety), label: 'Health'),
            NavigationDestination(icon: Icon(Icons.sync), label: 'Sync'),
            NavigationDestination(icon: Icon(Icons.schedule), label: 'Shifts'),
            NavigationDestination(icon: Icon(Icons.receipt_long), label: 'Audit'),
          ],
        ),
      ),
    );
  }
}

class KeyEntry extends StatefulWidget {
  final TerminalController ctrl;
  const KeyEntry({super.key, required this.ctrl});

  @override
  State<KeyEntry> createState() => _KeyEntryState();
}

class _KeyEntryState extends State<KeyEntry> {
  final _key = TextEditingController();

  @override
  void dispose() {
    _key.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: TextField(
          controller: _key,
          obscureText: true,
          autocorrect: false,
          enableSuggestions: false,
          decoration: InputDecoration(
            labelText: 'Terminal key',
            border: const OutlineInputBorder(),
            suffixIcon: IconButton(
              tooltip: 'Save terminal key',
              icon: const Icon(Icons.check),
              onPressed: () async {
                await widget.ctrl.setDeviceKey(_key.text);
                _key.clear();
              },
            ),
          ),
        ),
      );
}

class _ShiftOtScreen extends StatelessWidget {
  final TerminalController ctrl;
  const _ShiftOtScreen({required this.ctrl});

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        const Text('Terminal Scoped Shifts & OT Policy', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
        const SizedBox(height: 8),
        ...ctrl.scopedRoster.map((e) => Card(
              child: ListTile(
                leading: const Icon(Icons.badge),
                title: Text('${e.employeeCode} — ${e.displayName}'),
                subtitle: Text('${e.shiftName}\n${e.shiftTiming}'),
              ),
            )),
      ],
    );
  }
}

class _SyncStatusScreen extends StatelessWidget {
  final TerminalController ctrl;
  const _SyncStatusScreen({required this.ctrl});

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Row(
          children: [
            _kpi('Local', '${ctrl.totalCount}', FacePointColors.lightPrimaryText),
            const SizedBox(width: 8),
            _kpi('Synced', '${ctrl.syncedCount}', FacePointColors.deepEmerald),
            const SizedBox(width: 8),
            _kpi('Pending', '${ctrl.pendingCount}', FacePointColors.information),
          ],
        ),
        const SizedBox(height: 14),
        FilledButton.icon(
          onPressed: ctrl.syncPendingQueue,
          icon: const Icon(Icons.cloud_upload),
          label: const Text('Synchronize Pending Queue'),
        ),
      ],
    );
  }

  Widget _kpi(String label, String val, Color c) => Expanded(
        child: Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              children: [
                Text(val, style: TextStyle(fontSize: 22, fontWeight: FontWeight.bold, color: c)),
                Text(label, style: const TextStyle(fontSize: 12)),
              ],
            ),
          ),
        ),
      );
}

class _DeviceHealthScreen extends StatelessWidget {
  final TerminalController ctrl;
  const _DeviceHealthScreen({required this.ctrl});

  @override
  Widget build(BuildContext context) {
    final d = ctrl.deviceIntegrity;
    final eng = ctrl.engineInfo;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        // Offered only when there is no key or the server rejected it.
        if (ctrl.needsKey) KeyEntry(ctrl: ctrl),
        FilledButton.icon(
          onPressed: () => Navigator.of(context).push(
            MaterialPageRoute<void>(builder: (_) => EnrollmentScreen(ctrl: ctrl)),
          ),
          icon: const Icon(Icons.person_add),
          label: const Text('Enroll employee'),
        ),
        const SizedBox(height: 8),
        Card(
          child: SwitchListTile(
            title: const Text('Mode A — Android Kiosk Lock'),
            subtitle: Text(ctrl.isKioskLocked ? 'Locked to JOY FacePoint' : 'Unlocked'),
            value: ctrl.isKioskLocked,
            onChanged: ctrl.toggleKioskLock,
          ),
        ),
        const SizedBox(height: 8),
        Card(
          child: Column(
            children: [
              ListTile(title: const Text('Detector'), trailing: Text('${eng['detector'] ?? '—'}')),
              ListTile(title: const Text('Recognizer'), trailing: Text('${eng['recognizer'] ?? '—'}')),
              ListTile(title: const Text('Liveness'), trailing: Text('${eng['liveness'] ?? '—'}')),
              ListTile(title: const Text('Device Model'), trailing: Text('${d['deviceModel'] ?? '—'}')),
              ListTile(title: const Text('Rooted'), trailing: Text('${d['isRooted'] ?? false}')),
              ListTile(title: const Text('Free Storage'), trailing: Text('${d['freeStorageMb'] ?? 0} MB')),
            ],
          ),
        ),
      ],
    );
  }
}

class _AuditLogsScreen extends StatelessWidget {
  final TerminalController ctrl;
  const _AuditLogsScreen({required this.ctrl});

  @override
  Widget build(BuildContext context) {
    return ListView.builder(
      padding: const EdgeInsets.all(16),
      itemCount: ctrl.events.length,
      itemBuilder: (_, i) {
        final e = ctrl.events[i];
        return Card(
          child: ListTile(
            title: Text('#${e.monotonicSeq} • ${e.employeeCode} (${e.action.code})'),
            subtitle: Text('ID: ${e.eventId}\nSig: ${e.payloadSignature.substring(0, 16)}...\n${e.syncNote ?? ''}'),
            trailing: Text(e.syncStatus.code),
          ),
        );
      },
    );
  }
}
