import React from "react";
import { FileUpload as ArkFileUpload } from "@ark-ui/react/file-upload";
import { Camera, Trash2 } from "lucide-react";
import Button from "../Button/Button";
import "./FileUpload.css";

export interface FileUploadProps {
  label?: string;
  helperText?: string;
  triggerText?: string;
  onFileChange?: (file: File | null) => void;
  className?: string;
}

export function FileUpload({
  label,
  helperText,
  triggerText = "Scatta o scegli una foto",
  onFileChange,
  className = "",
}: FileUploadProps) {
  return (
    <ArkFileUpload.Root
      maxFiles={1}
      accept="image/*"
      onFileChange={(details) => {
        onFileChange?.(details.acceptedFiles[0] ?? null);
      }}
      className={`upload-root ${className}`}
    >
      {label && (
        <ArkFileUpload.Label className="upload-label">
          {label}
        </ArkFileUpload.Label>
      )}

      <ArkFileUpload.Context>
        {(api) => (
          <>
            {/* Mostra la dropzone solo se non c'è ancora una foto selezionata */}
            {api.acceptedFiles.length === 0 && (
              <ArkFileUpload.Dropzone className="upload-dropzone">
                <div className="upload-icon-wrap">
                  <Camera size={24} />
                </div>
                <ArkFileUpload.Trigger asChild>
                  <Button variant="neutral" size="sm">
                    {triggerText}
                  </Button>
                </ArkFileUpload.Trigger>
                {helperText && (
                  <span className="upload-helper">{helperText}</span>
                )}
              </ArkFileUpload.Dropzone>
            )}

            {/* Anteprima della foto selezionata/scattata */}
            <ArkFileUpload.ItemGroup className="upload-preview-group">
              {api.acceptedFiles.map((file) => (
                <ArkFileUpload.Item
                  key={file.name}
                  file={file}
                  className="upload-item"
                >
                  <ArkFileUpload.ItemPreview
                    type="image/*"
                    className="upload-preview"
                  >
                    <ArkFileUpload.ItemPreviewImage className="upload-preview-img" />
                  </ArkFileUpload.ItemPreview>

                  <div className="upload-item-bar">
                    <ArkFileUpload.ItemName className="upload-item-name" />
                    <ArkFileUpload.ItemDeleteTrigger asChild>
                      <Button
                        variant="icon"
                        size="sm"
                        className="upload-delete"
                        aria-label="Rimuovi foto"
                      >
                        <Trash2 size={16} />
                      </Button>
                    </ArkFileUpload.ItemDeleteTrigger>
                  </div>
                </ArkFileUpload.Item>
              ))}
            </ArkFileUpload.ItemGroup>
          </>
        )}
      </ArkFileUpload.Context>

      <ArkFileUpload.HiddenInput />
    </ArkFileUpload.Root>
  );
}

export default FileUpload;
