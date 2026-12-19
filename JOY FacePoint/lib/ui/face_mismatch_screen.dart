import 'dart:async';

import 'package:flutter/material.dart';

import 'brand.dart';
import 'motion.dart';
import 'theme.dart';

/// Screen 27, route `/face-mismatch`. Shown when the on-device match did not accept the face.
///
/// Shows no name, score or reason, and records nothing. A retry starts a fresh liveness scan,
/// so the old one is never reused. shortcut: the terminal has no server attempt count or cooldown
/// to show, so retries are not limited here; add them when the server provides them.
class FaceMismatchScreen extends StatelessWidget {
  final String action;
  final String location;
  final bool preview;
  final VoidCallback onRetry;
  final VoidCallback onCancel;

  const FaceMismatchScreen({
    super.key,
    required this.action,
    required this.location,
    required this.preview,
    required this.onRetry,
    required this.onCancel,
  });

  @override
  Widget build(BuildContext context) => VerificationRecoveryScreen(
    action: action,
    location: location,
    preview: preview,
    onRetry: onRetry,
    onCancel: onCancel,
    title: 'Face Not Matched',
    message: "We couldn't verify your identity. Please adjust your position and try again.",
    statusLabel: 'Identity Verification Unsuccessful',
    resultTitle: 'Not Matched',
    resultLines: const ['No attendance was recorded.'],
    previewNote: 'Preview: no face was compared.',
    assistance: 'Please ask your factory supervisor for assistance.',
    guidance: const [
      (Icons.center_focus_strong, 'Face positioning', [
        'Look directly at the camera.',
        'Keep your face inside the scanning frame and fully visible.',
        'Keep a comfortable distance and hold still.',
        'If your face is partly covered, show as much of it as you comfortably can.',
        'Make sure only you are in front of the camera.',
      ]),
      (Icons.wb_sunny_outlined, 'Lighting', [
        'Face the light where possible.',
        'Avoid strong light directly behind you.',
        'Avoid deep shadows across your face.',
        'Move to a better-lit spot if needed.',
      ]),
    ],
  );
}

/// The shared "it did not work, here is how to try again" screen of Screens 27 and 28.
class VerificationRecoveryScreen extends StatefulWidget {
  final String action;
  final String location;

  /// Only adds the preview note: nothing in the preview was checked.
  final bool preview;
  final VoidCallback onRetry;
  final VoidCallback onCancel;
  final String title;
  final String message;
  final String statusLabel;
  final String resultTitle;
  final List<String> resultLines;
  final String previewNote;
  final String assistance;
  final List<(IconData, String, List<String>)> guidance;

  /// What the retry card says.
  final String retryLine;

  /// Failures the person cannot fix by moving are red; ones they can are amber.
  final Color accent;

  /// Opens the app's own Android settings. When it is given, coming back from them tries again.
  final VoidCallback? onSettings;

  const VerificationRecoveryScreen({
    super.key,
    required this.action,
    required this.location,
    required this.preview,
    required this.onRetry,
    required this.onCancel,
    required this.title,
    required this.message,
    required this.statusLabel,
    required this.resultTitle,
    required this.resultLines,
    required this.previewNote,
    required this.assistance,
    required this.guidance,
    this.retryLine = 'Please adjust your position and try again.',
    this.accent = FacePointColors.warning,
    this.onSettings,
  });

  @override
  State<VerificationRecoveryScreen> createState() => _VerificationRecoveryScreenState();
}

class _VerificationRecoveryScreenState extends State<VerificationRecoveryScreen> with WidgetsBindingObserver {
  static const _idleLimit = Duration(seconds: 45);
  static const _white = TextStyle(color: Colors.white, fontSize: 14);
  static const _muted = TextStyle(color: FacePointColors.darkSecondaryText, fontSize: 13);

  late final Timer _timer;
  bool _retrying = false;
  bool _help = false;
  bool _inSettings = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _timer = Timer(_idleLimit, widget.onCancel);
  }

  // Back from Settings: the camera is tried again, which asks Android; nothing is assumed granted.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && _inSettings) {
      _inSettings = false;
      _retry();
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _timer.cancel();
    super.dispose();
  }

  Color get _accentText => widget.accent == FacePointColors.error ? FacePointColors.errorOnDark : widget.accent;

  void _retry() {
    if (_retrying) return;
    setState(() => _retrying = true);
    _timer.cancel();
    widget.onRetry();
  }

  Widget _card(List<Widget> children, {Color border = Colors.white12}) => Container(
    width: double.infinity,
    margin: const EdgeInsets.only(top: 12),
    padding: const EdgeInsets.all(14),
    decoration: BoxDecoration(
      color: FacePointColors.darkSurface,
      borderRadius: BorderRadius.circular(16),
      border: Border.all(color: border),
    ),
    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: children),
  );

  Widget _title(IconData icon, Color color, String text) => Row(
    children: [
      Icon(icon, color: color, size: 20),
      const SizedBox(width: 8),
      Expanded(
        child: Text(text, style: TextStyle(color: color, fontSize: 16, fontWeight: FontWeight.w700)),
      ),
    ],
  );

  Widget _tip(String text) => Padding(
    padding: const EdgeInsets.only(top: 6),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text('•  ', style: _white),
        Expanded(child: Text(text, style: _white)),
      ],
    ),
  );

  Widget _hero() => Column(
    children: [
      Container(
        width: 96,
        height: 96,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          border: Border.all(color: widget.accent, width: 2),
        ),
        child: FaceMark(size: 52, color: widget.accent),
      ),
      const SizedBox(height: 16),
      Semantics(
        liveRegion: true,
        child: Text(
          widget.title,
          textAlign: TextAlign.center,
          style: TextStyle(color: Colors.white, fontSize: 24, fontWeight: FontWeight.w800),
        ),
      ),
      const SizedBox(height: 8),
      Text(widget.message, textAlign: TextAlign.center, style: _white),
      const SizedBox(height: 10),
      Text(
        widget.statusLabel,
        textAlign: TextAlign.center,
        style: TextStyle(color: _accentText, fontSize: 13, fontWeight: FontWeight.w600),
      ),
    ],
  );

  List<Widget> _status() => [
    _card(border: widget.accent, [
      _title(Icons.face_retouching_off, _accentText, widget.resultTitle),
      const SizedBox(height: 6),
      for (final line in widget.resultLines) Text(line, style: _white),
      if (widget.preview) Text(widget.previewNote, style: _muted),
    ]),
    _card([
      _title(Icons.refresh, FacePointColors.aiCyan, 'Retry Available'),
      const SizedBox(height: 6),
      Text(widget.retryLine, style: _white),
    ]),
  ];

  List<Widget> _guidance() => [
    for (final (icon, title, tips) in widget.guidance)
      _card([_title(icon, FacePointColors.aiCyan, title), for (final tip in tips) _tip(tip)]),
  ];

  List<Widget> _actions() => [
    FilledButton.icon(
      onPressed: _retrying ? null : _retry,
      icon: const Icon(Icons.camera_alt),
      label: const Text('Try Again'),
    ),
    const SizedBox(height: 4),
    if (widget.onSettings != null)
      OutlinedButton.icon(
        onPressed: () {
          _inSettings = true;
          widget.onSettings!();
        },
        icon: const Icon(Icons.settings),
        style: OutlinedButton.styleFrom(foregroundColor: Colors.white),
        label: const Text('Camera Settings'),
      ),
    if (_help)
      SetupHelp(widget.assistance)
    else
      OutlinedButton(
        onPressed: () => setState(() => _help = true),
        style: OutlinedButton.styleFrom(foregroundColor: Colors.white),
        child: const Text('Get Assistance'),
      ),
    TextButton(
      onPressed: widget.onCancel,
      style: TextButton.styleFrom(foregroundColor: Colors.white),
      child: const Text('Back to Start'),
    ),
  ];

  @override
  Widget build(BuildContext context) {
    final header = Row(
      children: [
        const FaceMark(size: 32, color: FacePointColors.aiCyan),
        const SizedBox(width: 10),
        Expanded(
          child: Text(
            '${widget.location}\n${widget.action} · identity',
            style: const TextStyle(color: Colors.white70, fontSize: 12.5),
          ),
        ),
      ],
    );
    return KioskScaffold(
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, box) {
            final wide = box.maxWidth > 700 && box.maxWidth > box.maxHeight;
            final left = [Entrance(child: _hero()), ..._status()];
            final right = [..._guidance(), const SizedBox(height: 12), ..._actions()];
            return Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                children: [
                  header,
                  const SizedBox(height: 8),
                  Expanded(
                    child: SingleChildScrollView(
                      child: wide
                          ? Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Expanded(child: Column(children: left)),
                                const SizedBox(width: 16),
                                Expanded(child: Column(children: right)),
                              ],
                            )
                          : Column(children: [...left, ..._guidance()]),
                    ),
                  ),
                  // shortcut: on narrow screens the actions stay pinned so Try Again never scrolls away.
                  if (!wide) ..._actions(),
                ],
              ),
            );
          },
        ),
      ),
    );
  }
}

/// A plain line, not a control: no approval or override is offered from the kiosk.
class SetupHelp extends StatelessWidget {
  final String text;
  const SetupHelp(this.text, {super.key});

  @override
  Widget build(BuildContext context) => Semantics(
    liveRegion: true,
    child: Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Text(
        text,
        textAlign: TextAlign.center,
        style: const TextStyle(color: FacePointColors.aiCyan, fontSize: 14, fontWeight: FontWeight.w600),
      ),
    ),
  );
}
