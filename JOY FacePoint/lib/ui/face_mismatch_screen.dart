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
class FaceMismatchScreen extends StatefulWidget {
  final String action;
  final String location;

  /// Only changes the footer note: nothing in the preview was compared.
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
  State<FaceMismatchScreen> createState() => _FaceMismatchScreenState();
}

class _FaceMismatchScreenState extends State<FaceMismatchScreen> {
  static const _idleLimit = Duration(seconds: 45);
  static const _white = TextStyle(color: Colors.white, fontSize: 14);
  static const _muted = TextStyle(color: FacePointColors.darkSecondaryText, fontSize: 13);

  late final Timer _timer;
  bool _retrying = false;
  bool _help = false;

  @override
  void initState() {
    super.initState();
    _timer = Timer(_idleLimit, widget.onCancel);
  }

  @override
  void dispose() {
    _timer.cancel();
    super.dispose();
  }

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
          border: Border.all(color: FacePointColors.warning, width: 2),
        ),
        child: const FaceMark(size: 52, color: FacePointColors.warning),
      ),
      const SizedBox(height: 16),
      Semantics(
        liveRegion: true,
        child: const Text(
          'Face Not Matched',
          textAlign: TextAlign.center,
          style: TextStyle(color: Colors.white, fontSize: 24, fontWeight: FontWeight.w800),
        ),
      ),
      const SizedBox(height: 8),
      const Text(
        "We couldn't verify your identity. Please adjust your position and try again.",
        textAlign: TextAlign.center,
        style: _white,
      ),
      const SizedBox(height: 10),
      const Text(
        'Identity Verification Unsuccessful',
        textAlign: TextAlign.center,
        style: TextStyle(color: FacePointColors.warning, fontSize: 13, fontWeight: FontWeight.w600),
      ),
    ],
  );

  List<Widget> _status() => [
    _card(border: FacePointColors.warning, [
      _title(Icons.face_retouching_off, FacePointColors.warning, 'Not Matched'),
      const SizedBox(height: 6),
      const Text('No attendance was recorded.', style: _white),
      if (widget.preview) const Text('Preview: no face was compared.', style: _muted),
    ]),
    _card([
      _title(Icons.refresh, FacePointColors.aiCyan, 'Retry Available'),
      const SizedBox(height: 6),
      const Text('Please adjust your position and try again.', style: _white),
    ]),
  ];

  List<Widget> _guidance() => [
    _card([
      _title(Icons.center_focus_strong, FacePointColors.aiCyan, 'Face positioning'),
      _tip('Look directly at the camera.'),
      _tip('Keep your face inside the scanning frame and fully visible.'),
      _tip('Keep a comfortable distance and hold still.'),
      _tip('If your face is partly covered, show as much of it as you comfortably can.'),
      _tip('Make sure only you are in front of the camera.'),
    ]),
    _card([
      _title(Icons.wb_sunny_outlined, FacePointColors.aiCyan, 'Lighting'),
      _tip('Face the light where possible.'),
      _tip('Avoid strong light directly behind you.'),
      _tip('Avoid deep shadows across your face.'),
      _tip('Move to a better-lit spot if needed.'),
    ]),
  ];

  List<Widget> _actions() => [
    FilledButton.icon(
      onPressed: _retrying ? null : _retry,
      icon: const Icon(Icons.camera_alt),
      label: const Text('Try Again'),
    ),
    const SizedBox(height: 4),
    if (_help)
      const SetupHelp('Please ask your factory supervisor for assistance.')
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
