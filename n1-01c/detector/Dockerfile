# N1-01C: CenterPoint (mmdetection3d, trained on nuScenes) for click-to-select cuboids.
# Separate image: does not touch any CVAT image. GPU optional (falls back to CPU).
FROM pytorch/pytorch:2.1.2-cuda11.8-cudnn8-runtime

ENV PIP_NO_CACHE_DIR=1 PYTHONDONTWRITEBYTECODE=1
RUN pip install "numpy<2" "mmengine==0.10.4" \
 && pip install "mmcv==2.1.0" -f https://download.openmmlab.com/mmcv/dist/cu118/torch2.1.0/index.html \
 && pip install "mmdet==3.2.0" "mmdet3d==1.4.0"

WORKDIR /opt/n101c
