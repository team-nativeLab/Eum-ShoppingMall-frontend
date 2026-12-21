import { Button } from '@eum/ui/components/Button';
import { Modal } from '@eum/ui/components/Modal';
import { useEffect, useRef, useState } from 'react';

const MAX_ADJUSTED_IMAGE_LONG_EDGE = 4096;
const MAX_PREVIEW_IMAGE_LONG_EDGE = 960;

interface CropRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface AdminImageAdjustmentDialogProps {
  file: File | null;
  selectionId: number;
  busy: boolean;
  onClose: () => void;
  onConfirm: (file: File) => Promise<string | null>;
}

function getCropRegion(
  width: number,
  height: number,
  zoom: number,
  focusX: number,
  focusY: number,
): CropRegion {
  const cropWidth = width / zoom;
  const cropHeight = height / zoom;
  return {
    x: (width - cropWidth) * (focusX / 100),
    y: (height - cropHeight) * (focusY / 100),
    width: cropWidth,
    height: cropHeight,
  };
}

function getExtension(mimeType: string): string {
  if (mimeType === 'image/jpeg') return 'jpg';
  if (mimeType === 'image/webp') return 'webp';
  return 'png';
}

function toBlob(canvas: HTMLCanvasElement, mimeType: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('이미지를 변환하지 못했습니다.'));
      },
      mimeType,
      0.92,
    );
  });
}

export function AdminImageAdjustmentDialog({
  file,
  selectionId,
  busy,
  onClose,
  onConfirm,
}: AdminImageAdjustmentDialogProps) {
  if (!file) return null;

  return (
    <ImageAdjustmentDialogContent
      key={selectionId}
      file={file}
      busy={busy}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  );
}

function ImageAdjustmentDialogContent({
  file,
  busy,
  onClose,
  onConfirm,
}: Omit<AdminImageAdjustmentDialogProps, 'file' | 'selectionId'> & { file: File }) {
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const [sourceImage, setSourceImage] = useState<HTMLImageElement | null>(null);
  const [loadError, setLoadError] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [zoom, setZoom] = useState(1);
  const [focusX, setFocusX] = useState(50);
  const [focusY, setFocusY] = useState(50);
  const [outputScale, setOutputScale] = useState(100);
  const [isConverting, setIsConverting] = useState(false);

  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    let isActive = true;

    image.onload = () => {
      if (isActive) setSourceImage(image);
    };
    image.onerror = () => {
      if (isActive) setLoadError('이미지를 미리 볼 수 없습니다. 다른 파일을 선택해 주세요.');
    };
    image.src = objectUrl;

    return () => {
      isActive = false;
      URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !sourceImage) return;

    const cropRegion = getCropRegion(
      sourceImage.naturalWidth,
      sourceImage.naturalHeight,
      zoom,
      focusX,
      focusY,
    );
    const previewScale = Math.min(
      1,
      MAX_PREVIEW_IMAGE_LONG_EDGE / Math.max(cropRegion.width, cropRegion.height),
    );
    const previewWidth = Math.max(1, Math.round(cropRegion.width * previewScale));
    const previewHeight = Math.max(1, Math.round(cropRegion.height * previewScale));
    canvas.width = previewWidth;
    canvas.height = previewHeight;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, previewWidth, previewHeight);
    context.drawImage(
      sourceImage,
      cropRegion.x,
      cropRegion.y,
      cropRegion.width,
      cropRegion.height,
      0,
      0,
      previewWidth,
      previewHeight,
    );
  }, [focusX, focusY, sourceImage, zoom]);

  const outputDimensions = sourceImage
    ? getCropRegion(sourceImage.naturalWidth, sourceImage.naturalHeight, zoom, focusX, focusY)
    : null;
  const requestedOutputWidth = outputDimensions
    ? Math.max(1, Math.round(outputDimensions.width * (outputScale / 100)))
    : 0;
  const requestedOutputHeight = outputDimensions
    ? Math.max(1, Math.round(outputDimensions.height * (outputScale / 100)))
    : 0;
  const requestedLongEdge = Math.max(requestedOutputWidth, requestedOutputHeight);
  const resolutionScale =
    requestedLongEdge > 0 ? Math.min(1, MAX_ADJUSTED_IMAGE_LONG_EDGE / requestedLongEdge) : 1;
  const outputWidth = outputDimensions
    ? Math.max(1, Math.round(requestedOutputWidth * resolutionScale))
    : 0;
  const outputHeight = outputDimensions
    ? Math.max(1, Math.round(requestedOutputHeight * resolutionScale))
    : 0;
  const isOutputResolutionCapped = requestedLongEdge > MAX_ADJUSTED_IMAGE_LONG_EDGE;
  const fullOutputLongEdge = outputDimensions
    ? Math.min(
        MAX_ADJUSTED_IMAGE_LONG_EDGE,
        Math.max(outputDimensions.width, outputDimensions.height),
      )
    : 0;
  const previewDisplayScale = fullOutputLongEdge
    ? Math.min(1, Math.max(outputWidth, outputHeight) / fullOutputLongEdge)
    : 1;

  const handleAdjustedUpload = async () => {
    if (!sourceImage || !outputDimensions || busy || isConverting) return;
    setUploadError('');
    setIsConverting(true);

    try {
      const canvas = document.createElement('canvas');
      canvas.width = outputWidth;
      canvas.height = outputHeight;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('이미지 편집 기능을 사용할 수 없습니다.');
      context.drawImage(
        sourceImage,
        outputDimensions.x,
        outputDimensions.y,
        outputDimensions.width,
        outputDimensions.height,
        0,
        0,
        outputWidth,
        outputHeight,
      );

      const blob = await toBlob(canvas, file.type);
      const extension = getExtension(blob.type);
      const baseName = file.name.replace(/\.[^.]+$/, '');
      const adjustedFile = new File([blob], `${baseName}.${extension}`, {
        type: blob.type,
        lastModified: Date.now(),
      });
      const errorMessage = await onConfirm(adjustedFile);
      if (errorMessage) setUploadError(errorMessage);
    } catch (error) {
      setUploadError(
        error instanceof Error
          ? error.message
          : '이미지를 조절하지 못했습니다. 다시 시도해 주세요.',
      );
    } finally {
      setIsConverting(false);
    }
  };

  const handleOriginalUpload = async () => {
    if (!sourceImage || loadError || busy || isConverting) return;
    setUploadError('');
    setIsConverting(true);
    try {
      const errorMessage = await onConfirm(file);
      if (errorMessage) setUploadError(errorMessage);
    } catch (error) {
      setUploadError(
        error instanceof Error
          ? error.message
          : '이미지를 업로드하지 못했습니다. 다시 시도해 주세요.',
      );
    } finally {
      setIsConverting(false);
    }
  };

  const isBusy = busy || isConverting;

  return (
    <Modal
      isOpen
      onClose={() => {
        if (!isBusy) onClose();
      }}
      title="이미지 크기 조절"
      description="미리보기에서 자르기 위치와 확대 비율, 저장 크기를 조절한 뒤 업로드하세요."
      showCloseButton
      closeButtonLabel="이미지 조절 닫기"
      className="max-h-[calc(100dvh-calc(var(--spacing)*32))] max-w-720 overflow-y-auto"
      actions={
        <>
          <Button type="button" variant="secondary" disabled={isBusy} onClick={onClose}>
            취소
          </Button>
          <Button
            variant="secondary"
            type="button"
            disabled={isBusy || !sourceImage || Boolean(loadError)}
            onClick={() => void handleOriginalUpload()}
          >
            원본 업로드
          </Button>
          <Button
            type="button"
            disabled={isBusy || !sourceImage || Boolean(loadError)}
            onClick={() => void handleAdjustedUpload()}
          >
            {isBusy ? '업로드 중…' : '조절 후 업로드'}
          </Button>
        </>
      }
    >
      <div className="mt-16 grid gap-16">
        <p className="text-caption text-text-2">
          원본 업로드를 선택하면 GIF 애니메이션을 포함한 원본 파일을 그대로 보냅니다. 조절한
          이미지는 현재 보이는 프레임만 저장됩니다.
        </p>
        {sourceImage ? (
          <canvas
            ref={previewCanvasRef}
            role="img"
            aria-label={`${file.name} 이미지 조절 미리보기`}
            style={{ transform: `scale(${previewDisplayScale})` }}
            className="mx-auto block h-auto max-h-320 max-w-full rounded-8 bg-surface object-contain"
          />
        ) : (
          <p
            role={loadError ? 'alert' : 'status'}
            className="rounded-8 bg-surface p-16 text-body-s"
          >
            {loadError || '이미지를 불러오는 중입니다.'}
          </p>
        )}
        {sourceImage ? (
          <div className="grid gap-12">
            <label className="grid gap-4 text-label-s" htmlFor="admin-image-zoom">
              확대 비율: {Math.round(zoom * 100)}%
              <input
                id="admin-image-zoom"
                type="range"
                min="100"
                max="300"
                step="5"
                value={Math.round(zoom * 100)}
                onChange={(event) => setZoom(Number(event.target.value) / 100)}
                disabled={isBusy}
              />
            </label>
            <label className="grid gap-4 text-label-s" htmlFor="admin-image-focus-x">
              가로 자르기 위치: {focusX}%
              <input
                id="admin-image-focus-x"
                type="range"
                min="0"
                max="100"
                step="1"
                value={focusX}
                onChange={(event) => setFocusX(Number(event.target.value))}
                disabled={isBusy || zoom === 1}
              />
            </label>
            <label className="grid gap-4 text-label-s" htmlFor="admin-image-focus-y">
              세로 자르기 위치: {focusY}%
              <input
                id="admin-image-focus-y"
                type="range"
                min="0"
                max="100"
                step="1"
                value={focusY}
                onChange={(event) => setFocusY(Number(event.target.value))}
                disabled={isBusy || zoom === 1}
              />
            </label>
            <label className="grid gap-4 text-label-s" htmlFor="admin-image-output-scale">
              저장 크기: {outputScale}% ({outputWidth} × {outputHeight}px)
              <input
                id="admin-image-output-scale"
                type="range"
                min="25"
                max="100"
                step="5"
                value={outputScale}
                onChange={(event) => setOutputScale(Number(event.target.value))}
                disabled={isBusy}
              />
            </label>
            {isOutputResolutionCapped ? (
              <p className="text-caption text-text-2">
                긴 변 4096px 제한을 적용해 원본 비율을 유지한 {outputWidth} × {outputHeight}px로
                저장합니다.
              </p>
            ) : null}
          </div>
        ) : null}
        {uploadError ? (
          <p role="alert" className="text-body-s text-danger">
            {uploadError}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
