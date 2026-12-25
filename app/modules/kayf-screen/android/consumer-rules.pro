# CameraControls.kt asks expo-camera's view for its open camera and what it does now.
-keep class expo.modules.camera.ExpoCameraView {
  public *** getCamera();
  public *** getKayfState();
}
